import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { createAuthMiddleware, TokenVerifier } from '../middleware/auth.js';
import { extensionForMime, validateMagicBytes } from '../middleware/validation.js';
import { hashIdentifier } from '../services/cryptoService.js';
import { ChallengeItem, VerificationDatabase } from '../services/databaseService.js';
import { VerificationJobQueue } from '../services/jobQueue.js';
import { StorageService } from '../services/storageService.js';

const CHALLENGE_POOL: ChallengeItem[] = [
  { type: 'TURN_LEFT', instruction: 'Turn your head slightly to the left' },
  { type: 'TURN_RIGHT', instruction: 'Turn your head slightly to the right' },
  { type: 'SMILE', instruction: 'Give a natural smile' },
  { type: 'NOD', instruction: 'Nod your head gently once' },
];

function generateRandomizedChallenges(): ChallengeItem[] {
  const pool = [...CHALLENGE_POOL];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return [
    { type: 'LOOK_STRAIGHT', instruction: 'Look directly at the camera' },
    pool[0],
    pool[1],
  ];
}

const startSchema = z.object({
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Explicit biometric processing consent is required' }),
  }),
});

const sessionActionSchema = z.object({
  sessionId: z.string().uuid(),
});

const adminRejectSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

const adminApproveSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export function createVerificationRouter(deps: {
  db: VerificationDatabase;
  storage: StorageService;
  queue: VerificationJobQueue;
  verifyToken: TokenVerifier;
}) {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(deps.db, deps.verifyToken);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.VERIFICATION_VIDEO_MAX_SIZE, files: 1 },
  });

  // 1. POST /api/verification/start
  router.post('/start', requireAuth, async (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
    }

    const userId = req.user!.id;
    const latest = await deps.db.getLatestSessionForUser(userId);
    if (latest?.status === 'VERIFIED') {
      return res.status(409).json({ error: 'Profile is already verified' });
    }

    const retryCount = latest ? latest.retry_count : 0;
    if (retryCount >= env.MAX_VERIFICATION_RETRIES) {
      return res.status(429).json({
        error: 'Maximum verification attempts reached. Please contact support for assistance.',
      });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    const challenges = generateRandomizedChallenges();

    const session = await deps.db.createSession({
      user_id: userId,
      status: 'IN_PROGRESS',
      challenges,
      consent_accepted_at: now.toISOString(),
      started_at: now.toISOString(),
      completed_at: null,
      expires_at: expiresAt,
      retry_count: retryCount,
      failure_reason: null,
      ip_hash: req.ip ? hashIdentifier(req.ip) : null,
      user_agent_hash: req.get('user-agent') ? hashIdentifier(req.get('user-agent')!) : null,
    });

    await deps.db.logAudit({
      user_id: userId,
      session_id: session.id,
      actor_id: userId,
      event_type: 'verification.session_started',
      metadata: { challenge_types: challenges.map((c) => c.type) },
    });

    return res.status(201).json({
      sessionId: session.id,
      status: session.status,
      challenges: session.challenges,
      expiresAt: session.expires_at,
      retryCount: session.retry_count,
    });
  });

  // 2. POST /api/verification/upload
  router.post('/upload', requireAuth, (req, res, next) => {
    upload.single('media')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'Uploaded media exceeds maximum allowed size' });
        }
        return res.status(400).json({ error: err.message || 'Upload failed' });
      }
      next();
    });
  }, async (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (!z.string().uuid().safeParse(sessionId).success) {
      return res.status(400).json({ error: 'Valid sessionId is required' });
    }

    const session = await deps.db.getSessionById(sessionId);
    if (!session || session.user_id !== req.user!.id) {
      return res.status(404).json({ error: 'Verification session not found' });
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await deps.db.updateSession(session.id, { status: 'EXPIRED' });
      return res.status(410).json({ error: 'Verification session has expired. Please start a new session.' });
    }

    if (session.status !== 'IN_PROGRESS' && session.status !== 'NOT_STARTED') {
      return res.status(409).json({ error: `Cannot upload media when session is ${session.status}` });
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      return res.status(400).json({ error: 'Media file is required' });
    }

    const declaredMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!validateMagicBytes(file.buffer, declaredMime)) {
      return res.status(400).json({
        error: 'Unsupported or invalid media format. Please submit a valid WebM, MP4, JPEG, PNG, or WebP file.',
      });
    }

    const durationMsRaw = req.body?.durationMs !== undefined ? Number(req.body.durationMs) : null;
    if (durationMsRaw !== null) {
      if (!Number.isFinite(durationMsRaw) || durationMsRaw < 0 || durationMsRaw > env.VERIFICATION_VIDEO_MAX_DURATION * 1000) {
        return res.status(400).json({
          error: `Video duration must be ${env.VERIFICATION_VIDEO_MAX_DURATION} seconds or less`,
        });
      }
    }

    const ext = extensionForMime(declaredMime);
    const stored = await deps.storage.storeEncryptedBiometricMedia(
      req.user!.id,
      session.id,
      file.buffer,
      ext
    );

    const retentionExpiresAt = new Date(
      Date.now() + env.VERIFICATION_MEDIA_RETENTION_HOURS * 60 * 60 * 1000
    ).toISOString();

    const media = await deps.db.createMedia({
      session_id: session.id,
      user_id: req.user!.id,
      storage_key: stored.storageKey,
      media_type: declaredMime,
      byte_size: file.buffer.length,
      duration_ms: durationMsRaw,
      sha256_hash: stored.sha256Hex,
      encryption_iv: stored.ivHex,
      encryption_tag: stored.tagHex,
      expires_at: retentionExpiresAt,
    });

    await deps.db.logAudit({
      user_id: req.user!.id,
      session_id: session.id,
      actor_id: req.user!.id,
      event_type: 'verification.media_uploaded',
      metadata: { media_type: declaredMime, byte_size: file.buffer.length },
    });

    return res.status(201).json({
      mediaId: media.id,
      sessionId: session.id,
      mediaType: media.media_type,
      byteSize: media.byte_size,
      expiresAt: media.expires_at,
    });
  });

  // 3. POST /api/verification/submit
  router.post('/submit', requireAuth, async (req, res) => {
    const parsed = sessionActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid sessionId is required' });
    }

    const session = await deps.db.getSessionById(parsed.data.sessionId);
    if (!session || session.user_id !== req.user!.id) {
      return res.status(404).json({ error: 'Verification session not found' });
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await deps.db.updateSession(session.id, { status: 'EXPIRED' });
      return res.status(410).json({ error: 'Verification session has expired' });
    }

    if (session.status === 'PROCESSING' || session.status === 'VERIFIED' || session.status === 'MANUAL_REVIEW') {
      return res.status(200).json({ sessionId: session.id, status: session.status });
    }

    const media = await deps.db.getMediaBySessionId(session.id);
    if (!media) {
      return res.status(400).json({ error: 'Upload verification media before submitting' });
    }

    await deps.db.updateSession(session.id, { status: 'PROCESSING' });
    await deps.db.logAudit({
      user_id: req.user!.id,
      session_id: session.id,
      actor_id: req.user!.id,
      event_type: 'verification.submitted',
      metadata: {},
    });

    deps.queue.enqueue(session.id);

    return res.status(202).json({
      sessionId: session.id,
      status: 'PROCESSING',
    });
  });

  // 4. GET /api/verification/status
  router.get('/status', requireAuth, async (req, res) => {
    const session = await deps.db.getLatestSessionForUser(req.user!.id);
    if (!session) {
      return res.json({
        status: 'NOT_STARTED',
        session: null,
        result: null,
        maxRetries: env.MAX_VERIFICATION_RETRIES,
      });
    }

    if (session.status === 'IN_PROGRESS' && new Date(session.expires_at).getTime() <= Date.now()) {
      const expired = await deps.db.updateSession(session.id, { status: 'EXPIRED' });
      return res.json({
        status: expired.status,
        session: {
          id: expired.id,
          status: expired.status,
          challenges: expired.challenges,
          startedAt: expired.started_at,
          expiresAt: expired.expires_at,
          retryCount: expired.retry_count,
          failureReason: expired.failure_reason,
        },
        result: null,
        maxRetries: env.MAX_VERIFICATION_RETRIES,
      });
    }

    const result = await deps.db.getResultBySessionId(session.id);
    return res.json({
      status: session.status,
      session: {
        id: session.id,
        status: session.status,
        challenges: session.challenges,
        startedAt: session.started_at,
        completedAt: session.completed_at,
        expiresAt: session.expires_at,
        retryCount: session.retry_count,
        failureReason: session.failure_reason,
      },
      result: result
        ? {
            decision: result.decision,
            livenessStatus: result.liveness_status,
            faceMatchStatus: result.face_match_status,
            qualityStatus: result.quality_status,
            reviewReason: result.review_reason,
            reviewedAt: result.reviewed_at,
          }
        : null,
      maxRetries: env.MAX_VERIFICATION_RETRIES,
    });
  });

  // 5. POST /api/verification/retry
  router.post('/retry', requireAuth, async (req, res) => {
    const userId = req.user!.id;
    const latest = await deps.db.getLatestSessionForUser(userId);
    if (latest?.status === 'VERIFIED') {
      return res.status(409).json({ error: 'Profile is already verified' });
    }
    if (latest?.status === 'PROCESSING' || latest?.status === 'MANUAL_REVIEW') {
      return res.status(409).json({ error: `Cannot retry while verification is ${latest.status}` });
    }

    const nextRetryCount = latest ? latest.retry_count + 1 : 0;
    if (nextRetryCount >= env.MAX_VERIFICATION_RETRIES) {
      return res.status(429).json({
        error: 'Maximum retry limit reached. Please contact support.',
      });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    const challenges = generateRandomizedChallenges();

    const session = await deps.db.createSession({
      user_id: userId,
      status: 'IN_PROGRESS',
      challenges,
      consent_accepted_at: latest?.consent_accepted_at ?? now.toISOString(),
      started_at: now.toISOString(),
      completed_at: null,
      expires_at: expiresAt,
      retry_count: nextRetryCount,
      failure_reason: null,
      ip_hash: req.ip ? hashIdentifier(req.ip) : null,
      user_agent_hash: req.get('user-agent') ? hashIdentifier(req.get('user-agent')!) : null,
    });

    await deps.db.logAudit({
      user_id: userId,
      session_id: session.id,
      actor_id: userId,
      event_type: 'verification.retry_started',
      metadata: { retry_count: nextRetryCount },
    });

    return res.status(201).json({
      sessionId: session.id,
      status: session.status,
      challenges: session.challenges,
      expiresAt: session.expires_at,
      retryCount: session.retry_count,
    });
  });

  // 6. DELETE /api/verification/data
  router.delete('/data', requireAuth, async (req, res) => {
    const keys = await deps.db.deleteAllUserVerificationData(req.user!.id);
    await Promise.all(keys.map((k) => deps.storage.deleteBiometricMedia(k)));
    return res.json({ deleted: true, deletedMediaCount: keys.length });
  });

  // 7. GET /api/verification/admin/pending
  router.get('/admin/pending', requireAuth, requireAdmin, async (_req, res) => {
    const pending = await deps.db.listPendingAdminSessions();
    return res.json({
      items: pending.map(({ session, result, media }) => ({
        sessionId: session.id,
        userId: session.user_id,
        status: session.status,
        submittedAt: session.updated_at,
        challenges: session.challenges,
        retryCount: session.retry_count,
        mediaId: media?.id ?? null,
        mediaType: media?.media_type ?? null,
        result: result
          ? {
              livenessStatus: result.liveness_status,
              livenessScore: result.liveness_score,
              faceMatchStatus: result.face_match_status,
              faceMatchScore: result.face_match_score,
              qualityStatus: result.quality_status,
              decision: result.decision,
              reviewReason: result.review_reason,
              modelVersion: result.model_version,
            }
          : null,
      })),
    });
  });

  // 8. GET /api/verification/admin/media/:mediaId (Admin-only decrypted stream)
  router.get('/admin/media/:mediaId', requireAuth, requireAdmin, async (req, res) => {
    const mediaId = String(req.params.mediaId);
    if (!z.string().uuid().safeParse(mediaId).success) {
      return res.status(400).json({ error: 'Invalid mediaId' });
    }
    const media = await deps.db.getMediaById(mediaId);
    if (!media || media.deleted_at) {
      return res.status(404).json({ error: 'Media not found or expired' });
    }
    const buffer = await deps.storage.retrieveDecryptedBiometricMedia(
      media.storage_key,
      media.encryption_iv,
      media.encryption_tag
    );
    res.setHeader('Content-Type', media.media_type);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.send(buffer);
  });

  // 9. GET /api/verification/admin/:id
  router.get('/admin/:id', requireAuth, requireAdmin, async (req, res) => {
    const sessionId = String(req.params.id);
    if (!z.string().uuid().safeParse(sessionId).success) {
      return res.status(400).json({ error: 'Invalid session id' });
    }
    const session = await deps.db.getSessionById(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Verification session not found' });
    }
    const [result, media, auditLogs] = await Promise.all([
      deps.db.getResultBySessionId(sessionId),
      deps.db.getMediaBySessionId(sessionId),
      deps.db.listAuditLogsForSession(sessionId),
    ]);

    return res.json({
      session,
      result,
      media: media
        ? {
            id: media.id,
            mediaType: media.media_type,
            byteSize: media.byte_size,
            expiresAt: media.expires_at,
            streamPath: `/api/verification/admin/media/${media.id}`,
          }
        : null,
      auditLogs,
    });
  });

  // 10. POST /api/verification/admin/:id/approve
  router.post('/admin/:id/approve', requireAuth, requireAdmin, async (req, res) => {
    const sessionId = String(req.params.id);
    if (!z.string().uuid().safeParse(sessionId).success) {
      return res.status(400).json({ error: 'Invalid session id' });
    }
    const parsed = adminApproveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    const session = await deps.db.getSessionById(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Verification session not found' });
    }

    const now = new Date().toISOString();
    await deps.db.updateSession(sessionId, {
      status: 'VERIFIED',
      completed_at: session.completed_at ?? now,
      failure_reason: null,
    });

    const existingResult = await deps.db.getResultBySessionId(sessionId);
    await deps.db.upsertResult({
      session_id: sessionId,
      user_id: session.user_id,
      liveness_status: existingResult?.liveness_status ?? 'PASS',
      liveness_score: existingResult?.liveness_score ?? null,
      face_match_status: existingResult?.face_match_status ?? 'PASS',
      face_match_score: existingResult?.face_match_score ?? null,
      quality_status: existingResult?.quality_status ?? 'PASS',
      quality_details: existingResult?.quality_details ?? {},
      anti_spoof_details: existingResult?.anti_spoof_details ?? {},
      decision: 'VERIFIED',
      review_reason: parsed.data.reason || existingResult?.review_reason || 'Approved by moderator',
      model_version: existingResult?.model_version ?? 'manual-review',
      reviewed_by: req.user!.id,
      reviewed_at: now,
    });

    await deps.db.markUserVerified(session.user_id, now);
    await deps.db.createNotification(
      session.user_id,
      'Profile Verified!',
      'Your selfie verification was approved by our safety team.'
    );
    await deps.db.logAudit({
      user_id: session.user_id,
      session_id: sessionId,
      actor_id: req.user!.id,
      event_type: 'admin.approved',
      metadata: { reason: parsed.data.reason ?? null },
    });

    return res.json({ sessionId, status: 'VERIFIED', reviewedBy: req.user!.id, reviewedAt: now });
  });

  // 11. POST /api/verification/admin/:id/reject
  router.post('/admin/:id/reject', requireAuth, requireAdmin, async (req, res) => {
    const sessionId = String(req.params.id);
    if (!z.string().uuid().safeParse(sessionId).success) {
      return res.status(400).json({ error: 'Invalid session id' });
    }
    const parsed = adminRejectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason is required' });
    }

    const session = await deps.db.getSessionById(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Verification session not found' });
    }

    const now = new Date().toISOString();
    await deps.db.updateSession(sessionId, {
      status: 'FAILED',
      completed_at: session.completed_at ?? now,
      failure_reason: parsed.data.reason,
    });

    const existingResult = await deps.db.getResultBySessionId(sessionId);
    await deps.db.upsertResult({
      session_id: sessionId,
      user_id: session.user_id,
      liveness_status: existingResult?.liveness_status ?? 'FAIL',
      liveness_score: existingResult?.liveness_score ?? null,
      face_match_status: existingResult?.face_match_status ?? 'FAIL',
      face_match_score: existingResult?.face_match_score ?? null,
      quality_status: existingResult?.quality_status ?? 'PASS',
      quality_details: existingResult?.quality_details ?? {},
      anti_spoof_details: existingResult?.anti_spoof_details ?? {},
      decision: 'NOT_VERIFIED',
      review_reason: parsed.data.reason,
      model_version: existingResult?.model_version ?? 'manual-review',
      reviewed_by: req.user!.id,
      reviewed_at: now,
    });

    await deps.db.createNotification(
      session.user_id,
      'Verification Update',
      parsed.data.reason
    );
    await deps.db.logAudit({
      user_id: session.user_id,
      session_id: sessionId,
      actor_id: req.user!.id,
      event_type: 'admin.rejected',
      metadata: { reason: parsed.data.reason },
    });

    return res.json({ sessionId, status: 'FAILED', reviewedBy: req.user!.id, reviewedAt: now });
  });

  return router;
}
