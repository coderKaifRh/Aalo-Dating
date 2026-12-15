import { env } from '../config/env.js';
import { VerificationDatabase } from './databaseService.js';
import { StorageService } from './storageService.js';

export interface AIAnalysisOutput {
  decision: 'VERIFIED' | 'MANUAL_REVIEW' | 'NOT_VERIFIED';
  liveness_status: 'PASS' | 'UNCERTAIN' | 'FAIL';
  liveness_score: number;
  face_match_status: 'PASS' | 'UNCERTAIN' | 'FAIL';
  face_match_score: number;
  quality_status: 'PASS' | 'FAIL';
  quality_details: Record<string, unknown>;
  anti_spoof_details: Record<string, unknown>;
  review_reason: string;
  model_version: string;
  face_count_detected: number;
}

export type AIClientFn = (params: {
  selfieBuffer: Buffer;
  selfieMimeType: string;
  profilePhotos: Array<{ path: string; buffer: Buffer; mimeType: string }>;
  challenges: Array<{ type: string; instruction: string }>;
}) => Promise<AIAnalysisOutput>;

export async function callPythonAIService(params: {
  selfieBuffer: Buffer;
  selfieMimeType: string;
  profilePhotos: Array<{ path: string; buffer: Buffer; mimeType: string }>;
  challenges: Array<{ type: string; instruction: string }>;
}): Promise<AIAnalysisOutput> {
  const formData = new FormData();
  const ext = params.selfieMimeType.includes('mp4')
    ? 'mp4'
    : params.selfieMimeType.includes('webm')
      ? 'webm'
      : 'jpg';
  formData.append(
    'selfie_media',
    new Blob([new Uint8Array(params.selfieBuffer)], { type: params.selfieMimeType }),
    `selfie.${ext}`
  );
  formData.append('challenges_json', JSON.stringify(params.challenges));

  for (const photo of params.profilePhotos) {
    formData.append(
      'profile_photos',
      new Blob([new Uint8Array(photo.buffer)], { type: photo.mimeType }),
      photo.path.split('/').pop() || 'profile.jpg'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const resp = await fetch(`${env.AI_SERVICE_URL}/analyze-verification`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`AI service returned HTTP ${resp.status}: ${text}`);
    }
    return (await resp.json()) as AIAnalysisOutput;
  } finally {
    clearTimeout(timeout);
  }
}

export class VerificationJobQueue {
  private queue: string[] = [];
  private activeCount = 0;
  private maxConcurrency: number;

  constructor(
    private db: VerificationDatabase,
    private storage: StorageService,
    private aiClient: AIClientFn = callPythonAIService,
    maxConcurrency: number = env.MAX_CONCURRENT_INFERENCE
  ) {
    this.maxConcurrency = maxConcurrency;
  }

  enqueue(sessionId: string): void {
    if (!this.queue.includes(sessionId)) {
      this.queue.push(sessionId);
    }
    void this.drain();
  }

  private async drain(): Promise<void> {
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      const sessionId = this.queue.shift()!;
      this.activeCount += 1;
      void this.processSession(sessionId).finally(() => {
        this.activeCount -= 1;
        void this.drain();
      });
    }
  }

  async processSession(sessionId: string): Promise<void> {
    const session = await this.db.getSessionById(sessionId);
    if (!session) return;

    try {
      const media = await this.db.getMediaBySessionId(sessionId);
      if (!media) {
        await this.db.updateSession(sessionId, {
          status: 'FAILED',
          failure_reason: 'No verification media found for session.',
          completed_at: new Date().toISOString(),
        });
        return;
      }

      const photoPaths = await this.db.getUserProfilePhotoPaths(session.user_id);
      if (photoPaths.length === 0) {
        await this.db.upsertResult({
          session_id: sessionId,
          user_id: session.user_id,
          liveness_status: 'UNCERTAIN',
          liveness_score: null,
          face_match_status: 'UNCERTAIN',
          face_match_score: null,
          quality_status: 'PASS',
          quality_details: {},
          anti_spoof_details: {},
          decision: 'MANUAL_REVIEW',
          review_reason: 'User has no profile photos available for automated face matching.',
          model_version: 'system-guard',
          reviewed_by: null,
          reviewed_at: null,
        });
        await this.db.updateSession(sessionId, { status: 'MANUAL_REVIEW' });
        await this.db.logAudit({
          user_id: session.user_id,
          session_id: sessionId,
          actor_id: null,
          event_type: 'verification.routed_manual_review',
          metadata: { reason: 'no_profile_photos' },
        });
        return;
      }

      const [selfieBuffer, profilePhotos] = await Promise.all([
        this.storage.retrieveDecryptedBiometricMedia(
          media.storage_key,
          media.encryption_iv,
          media.encryption_tag
        ),
        this.storage.fetchUserProfilePhotos(photoPaths),
      ]);

      if (profilePhotos.length === 0) {
        await this.db.upsertResult({
          session_id: sessionId,
          user_id: session.user_id,
          liveness_status: 'UNCERTAIN',
          liveness_score: null,
          face_match_status: 'UNCERTAIN',
          face_match_score: null,
          quality_status: 'PASS',
          quality_details: {},
          anti_spoof_details: {},
          decision: 'MANUAL_REVIEW',
          review_reason: 'Profile photos could not be retrieved for automated comparison; routed to manual review.',
          model_version: 'system-guard',
          reviewed_by: null,
          reviewed_at: null,
        });
        await this.db.updateSession(sessionId, { status: 'MANUAL_REVIEW' });
        return;
      }

      const analysis = await this.aiClient({
        selfieBuffer,
        selfieMimeType: media.media_type,
        profilePhotos,
        challenges: session.challenges,
      });

      const now = new Date().toISOString();
      await this.db.upsertResult({
        session_id: sessionId,
        user_id: session.user_id,
        liveness_status: analysis.liveness_status,
        liveness_score: analysis.liveness_score,
        face_match_status: analysis.face_match_status,
        face_match_score: analysis.face_match_score,
        quality_status: analysis.quality_status,
        quality_details: analysis.quality_details,
        anti_spoof_details: analysis.anti_spoof_details,
        decision: analysis.decision,
        review_reason: analysis.review_reason,
        model_version: analysis.model_version,
        reviewed_by: null,
        reviewed_at: analysis.decision === 'VERIFIED' ? now : null,
      });

      if (analysis.decision === 'VERIFIED') {
        await this.db.updateSession(sessionId, {
          status: 'VERIFIED',
          completed_at: now,
          failure_reason: null,
        });
        await this.db.markUserVerified(session.user_id, now);
        await this.db.createNotification(
          session.user_id,
          'Profile Verified!',
          'Your selfie verification passed. Your verified badge is now active.'
        );
      } else if (analysis.decision === 'MANUAL_REVIEW') {
        await this.db.updateSession(sessionId, {
          status: 'MANUAL_REVIEW',
          failure_reason: null,
        });
        await this.db.createNotification(
          session.user_id,
          'Verification Under Review',
          'Your selfie verification has been queued for a quick manual review.'
        );
      } else {
        await this.db.updateSession(sessionId, {
          status: 'FAILED',
          completed_at: now,
          failure_reason: analysis.review_reason,
        });
        await this.db.createNotification(
          session.user_id,
          'Verification Update',
          analysis.review_reason
        );
      }

      await this.db.logAudit({
        user_id: session.user_id,
        session_id: sessionId,
        actor_id: null,
        event_type: `verification.ai_${analysis.decision.toLowerCase()}`,
        metadata: {
          liveness_status: analysis.liveness_status,
          face_match_status: analysis.face_match_status,
          quality_status: analysis.quality_status,
          model_version: analysis.model_version,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI processing failed';
      console.error('[VerificationJobQueue] processing error', { sessionId, error: msg });
      // Never auto-reject on transient AI service errors; route to MANUAL_REVIEW
      await this.db.upsertResult({
        session_id: sessionId,
        user_id: session.user_id,
        liveness_status: 'UNCERTAIN',
        liveness_score: null,
        face_match_status: 'UNCERTAIN',
        face_match_score: null,
        quality_status: 'PASS',
        quality_details: {},
        anti_spoof_details: { processing_error: msg },
        decision: 'MANUAL_REVIEW',
        review_reason: 'Automated verification encountered a temporary issue; routed for manual review.',
        model_version: 'fallback-manual',
        reviewed_by: null,
        reviewed_at: null,
      });
      await this.db.updateSession(sessionId, {
        status: 'MANUAL_REVIEW',
      });
      await this.db.logAudit({
        user_id: session.user_id,
        session_id: sessionId,
        actor_id: null,
        event_type: 'verification.processing_fallback_manual_review',
        metadata: { error: msg },
      });
    }
  }

  async purgeExpiredMedia(): Promise<number> {
    const expired = await this.db.getExpiredMedia(new Date().toISOString());
    for (const item of expired) {
      await this.storage.deleteBiometricMedia(item.storage_key);
      await this.db.markMediaDeleted(item.id);
    }
    return expired.length;
  }
}
