import { supabase } from '@/lib/supabase/client';

export type VerificationStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'PROCESSING'
  | 'MANUAL_REVIEW'
  | 'VERIFIED'
  | 'FAILED'
  | 'EXPIRED';

export interface VerificationChallenge {
  type: 'LOOK_STRAIGHT' | 'TURN_LEFT' | 'TURN_RIGHT' | 'SMILE' | 'NOD';
  instruction: string;
}

export interface VerificationStatusResponse {
  status: VerificationStatus;
  session: {
    id: string;
    status: VerificationStatus;
    challenges: VerificationChallenge[];
    startedAt: string;
    completedAt?: string | null;
    expiresAt: string;
    retryCount: number;
    failureReason?: string | null;
  } | null;
  result: {
    decision: 'VERIFIED' | 'MANUAL_REVIEW' | 'NOT_VERIFIED';
    livenessStatus: 'PASS' | 'UNCERTAIN' | 'FAIL';
    faceMatchStatus: 'PASS' | 'UNCERTAIN' | 'FAIL';
    qualityStatus: 'PASS' | 'FAIL';
    reviewReason: string | null;
    reviewedAt: string | null;
  } | null;
  maxRetries: number;
}

export interface AdminPendingVerificationItem {
  sessionId: string;
  userId: string;
  status: VerificationStatus;
  submittedAt: string;
  challenges: VerificationChallenge[];
  retryCount: number;
  mediaId: string | null;
  mediaType: string | null;
  result: {
    livenessStatus: 'PASS' | 'UNCERTAIN' | 'FAIL';
    livenessScore: number | null;
    faceMatchStatus: 'PASS' | 'UNCERTAIN' | 'FAIL';
    faceMatchScore: number | null;
    qualityStatus: 'PASS' | 'FAIL';
    decision: 'VERIFIED' | 'MANUAL_REVIEW' | 'NOT_VERIFIED';
    reviewReason: string | null;
    modelVersion: string;
  } | null;
}

const API_BASE =
  (import.meta.env.VITE_VERIFICATION_API_URL as string | undefined)?.replace(/\/$/, '') ||
  'http://localhost:4000';

const CHALLENGE_POOL: VerificationChallenge[] = [
  { type: 'TURN_LEFT', instruction: 'Turn your head slightly to the left' },
  { type: 'TURN_RIGHT', instruction: 'Turn your head slightly to the right' },
  { type: 'SMILE', instruction: 'Give a natural smile' },
  { type: 'NOD', instruction: 'Nod your head gently once' },
];

function buildFallbackChallenges(): VerificationChallenge[] {
  const shuffled = [...CHALLENGE_POOL].sort(() => Math.random() - 0.5);
  return [
    { type: 'LOOK_STRAIGHT', instruction: 'Look directly at the camera' },
    shuffled[0],
    shuffled[1],
  ];
}

function isBackendUnavailableError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof Error && /502|503|504|Failed to fetch|NetworkError/i.test(err.message)) {
    return true;
  }
  return false;
}

async function getAuthUserAndToken(): Promise<{ userId: string; token: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const userId = data.session?.user?.id;
  if (!token || !userId) {
    throw new Error('Authentication session required. Please sign in again.');
  }
  return { userId, token };
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = await getAuthUserAndToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${API_BASE}/api/verification${path}`, {
    ...init,
    headers,
  });

  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    throw new Error(`Verification server unavailable (${resp.status})`);
  }

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || `Verification API error (${resp.status})`);
  }
  return payload as T;
}

export const verificationService = {
  async getStatus(): Promise<VerificationStatusResponse> {
    try {
      return await apiFetch<VerificationStatusResponse>('/status', { method: 'GET' });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { userId } = await getAuthUserAndToken();
      const { data: session } = await supabase
        .from('verification_sessions')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!session) {
        return { status: 'NOT_STARTED', session: null, result: null, maxRetries: 5 };
      }

      const { data: result } = await supabase
        .from('verification_results')
        .select('*')
        .eq('session_id', session.id)
        .maybeSingle();

      return {
        status: session.status as VerificationStatus,
        session: {
          id: session.id,
          status: session.status as VerificationStatus,
          challenges: (session.challenges ?? []) as VerificationChallenge[],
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
        maxRetries: 5,
      };
    }
  },

  async startSession(consentAccepted: boolean): Promise<{
    sessionId: string;
    status: VerificationStatus;
    challenges: VerificationChallenge[];
    expiresAt: string;
    retryCount: number;
  }> {
    try {
      return await apiFetch('/start', {
        method: 'POST',
        body: JSON.stringify({ consentAccepted }),
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!consentAccepted) {
        throw new Error('Explicit biometric processing consent is required');
      }
      const { userId } = await getAuthUserAndToken();
      const challenges = buildFallbackChallenges();
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const { data: session, error } = await supabase
        .from('verification_sessions')
        .insert({
          user_id: userId,
          status: 'IN_PROGRESS',
          challenges,
          consent_accepted_at: new Date().toISOString(),
          expires_at: expiresAt,
        })
        .select('*')
        .single();

      if (error || !session) {
        throw new Error(error?.message || 'Could not start verification session');
      }

      return {
        sessionId: session.id,
        status: session.status as VerificationStatus,
        challenges,
        expiresAt: session.expires_at,
        retryCount: session.retry_count,
      };
    }
  },

  async uploadMedia(
    sessionId: string,
    mediaBlob: Blob,
    durationMs: number
  ): Promise<{ mediaId: string; sessionId: string; mediaType: string; byteSize: number }> {
    try {
      const form = new FormData();
      form.append('sessionId', sessionId);
      form.append('durationMs', String(Math.round(durationMs)));
      const ext = mediaBlob.type.includes('mp4') ? 'mp4' : 'webm';
      form.append('media', mediaBlob, `selfie.${ext}`);
      return await apiFetch('/upload', {
        method: 'POST',
        body: form,
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { userId } = await getAuthUserAndToken();
      const baseMime = (mediaBlob.type || 'video/webm').split(';')[0];
      const ext = baseMime.includes('mp4') ? 'mp4' : 'webm';
      const storageKey = `${userId}/${sessionId}/${crypto.randomUUID()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('verification-videos')
        .upload(storageKey, mediaBlob, { contentType: baseMime, upsert: false });

      if (uploadErr) {
        throw new Error(uploadErr.message || 'Video upload failed');
      }

      const { data: mediaRow, error: rowErr } = await supabase
        .from('verification_media')
        .insert({
          session_id: sessionId,
          user_id: userId,
          storage_key: storageKey,
          media_type: baseMime,
          byte_size: mediaBlob.size,
          duration_ms: Math.round(durationMs),
          sha256_hash: 'supabase-direct',
          encryption_iv: 'supabase-sse',
          encryption_tag: 'supabase-sse',
        })
        .select('*')
        .single();

      if (rowErr || !mediaRow) {
        throw new Error(rowErr?.message || 'Failed to record verification media');
      }

      return {
        mediaId: mediaRow.id,
        sessionId,
        mediaType: baseMime,
        byteSize: mediaBlob.size,
      };
    }
  },

  async submitSession(sessionId: string): Promise<{ sessionId: string; status: VerificationStatus }> {
    try {
      return await apiFetch('/submit', {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { userId } = await getAuthUserAndToken();
      await supabase
        .from('verification_sessions')
        .update({ status: 'PROCESSING', updated_at: new Date().toISOString() })
        .eq('id', sessionId)
        .eq('user_id', userId);
      return { sessionId, status: 'PROCESSING' };
    }
  },

  async retrySession(): Promise<{
    sessionId: string;
    status: VerificationStatus;
    challenges: VerificationChallenge[];
    expiresAt: string;
    retryCount: number;
  }> {
    try {
      return await apiFetch('/retry', { method: 'POST' });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      return this.startSession(true);
    }
  },

  async deleteMyBiometricData(): Promise<{ deleted: boolean; deletedMediaCount: number }> {
    try {
      return await apiFetch('/data', { method: 'DELETE' });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { userId } = await getAuthUserAndToken();
      await supabase.rpc('delete_user_verification_data', { p_user_id: userId });
      return { deleted: true, deletedMediaCount: 0 };
    }
  },

  async getAdminPending(): Promise<{ items: AdminPendingVerificationItem[] }> {
    try {
      return await apiFetch('/admin/pending', { method: 'GET' });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { data: sessions } = await supabase
        .from('verification_sessions')
        .select('*')
        .in('status', ['MANUAL_REVIEW', 'PROCESSING'])
        .order('created_at', { ascending: true })
        .limit(50);

      const items: AdminPendingVerificationItem[] = (sessions ?? []).map((s) => ({
        sessionId: s.id,
        userId: s.user_id,
        status: s.status as VerificationStatus,
        submittedAt: s.updated_at,
        challenges: (s.challenges ?? []) as VerificationChallenge[],
        retryCount: s.retry_count,
        mediaId: null,
        mediaType: null,
        result: null,
      }));
      return { items };
    }
  },

  async approveAdminSession(sessionId: string, reason?: string): Promise<{ status: string }> {
    try {
      return await apiFetch(`/admin/${sessionId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { error } = await supabase.rpc('admin_review_verification_session', {
        p_session_id: sessionId,
        p_decision: 'VERIFIED',
        p_reason: reason ?? null,
      });
      if (error) throw new Error(error.message);
      return { status: 'VERIFIED' };
    }
  },

  async rejectAdminSession(sessionId: string, reason: string): Promise<{ status: string }> {
    try {
      return await apiFetch(`/admin/${sessionId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const { error } = await supabase.rpc('admin_review_verification_session', {
        p_session_id: sessionId,
        p_decision: 'NOT_VERIFIED',
        p_reason: reason,
      });
      if (error) throw new Error(error.message);
      return { status: 'FAILED' };
    }
  },

  async fetchAdminMediaObjectUrl(mediaId: string): Promise<string> {
    const { token } = await getAuthUserAndToken();
    const resp = await fetch(`${API_BASE}/api/verification/admin/media/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new Error('Unable to load verification media');
    const blob = await resp.blob();
    return URL.createObjectURL(blob);
  },
};
