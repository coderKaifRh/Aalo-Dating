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

async function getAuthToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Authentication session required. Please sign in again.');
  }
  return token;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${API_BASE}/api/verification${path}`, {
    ...init,
    headers,
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || `Verification API error (${resp.status})`);
  }
  return payload as T;
}

export const verificationService = {
  getStatus(): Promise<VerificationStatusResponse> {
    return apiFetch<VerificationStatusResponse>('/status', { method: 'GET' });
  },

  startSession(consentAccepted: boolean): Promise<{
    sessionId: string;
    status: VerificationStatus;
    challenges: VerificationChallenge[];
    expiresAt: string;
    retryCount: number;
  }> {
    return apiFetch('/start', {
      method: 'POST',
      body: JSON.stringify({ consentAccepted }),
    });
  },

  uploadMedia(
    sessionId: string,
    mediaBlob: Blob,
    durationMs: number
  ): Promise<{ mediaId: string; sessionId: string; mediaType: string; byteSize: number }> {
    const form = new FormData();
    form.append('sessionId', sessionId);
    form.append('durationMs', String(Math.round(durationMs)));
    const ext = mediaBlob.type.includes('mp4') ? 'mp4' : 'webm';
    form.append('media', mediaBlob, `selfie.${ext}`);
    return apiFetch('/upload', {
      method: 'POST',
      body: form,
    });
  },

  submitSession(sessionId: string): Promise<{ sessionId: string; status: VerificationStatus }> {
    return apiFetch('/submit', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  },

  retrySession(): Promise<{
    sessionId: string;
    status: VerificationStatus;
    challenges: VerificationChallenge[];
    expiresAt: string;
    retryCount: number;
  }> {
    return apiFetch('/retry', { method: 'POST' });
  },

  deleteMyBiometricData(): Promise<{ deleted: boolean; deletedMediaCount: number }> {
    return apiFetch('/data', { method: 'DELETE' });
  },

  getAdminPending(): Promise<{ items: AdminPendingVerificationItem[] }> {
    return apiFetch('/admin/pending', { method: 'GET' });
  },

  approveAdminSession(sessionId: string, reason?: string): Promise<{ status: string }> {
    return apiFetch(`/admin/${sessionId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  rejectAdminSession(sessionId: string, reason: string): Promise<{ status: string }> {
    return apiFetch(`/admin/${sessionId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async fetchAdminMediaObjectUrl(mediaId: string): Promise<string> {
    const token = await getAuthToken();
    const resp = await fetch(`${API_BASE}/api/verification/admin/media/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new Error('Unable to load verification media');
    const blob = await resp.blob();
    return URL.createObjectURL(blob);
  },
};
