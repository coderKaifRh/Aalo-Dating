import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

export type SessionStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'PROCESSING'
  | 'MANUAL_REVIEW'
  | 'VERIFIED'
  | 'FAILED'
  | 'EXPIRED';

export interface ChallengeItem {
  type: 'LOOK_STRAIGHT' | 'TURN_LEFT' | 'TURN_RIGHT' | 'SMILE' | 'NOD';
  instruction: string;
}

export interface VerificationSessionRecord {
  id: string;
  user_id: string;
  status: SessionStatus;
  challenges: ChallengeItem[];
  consent_accepted_at: string | null;
  started_at: string;
  completed_at: string | null;
  expires_at: string;
  retry_count: number;
  failure_reason: string | null;
  ip_hash: string | null;
  user_agent_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationMediaRecord {
  id: string;
  session_id: string;
  user_id: string;
  storage_key: string;
  media_type: string;
  byte_size: number;
  duration_ms: number | null;
  sha256_hash: string;
  encryption_iv: string;
  encryption_tag: string;
  created_at: string;
  expires_at: string;
  deleted_at: string | null;
}

export interface VerificationResultRecord {
  id: string;
  session_id: string;
  user_id: string;
  liveness_status: 'PASS' | 'UNCERTAIN' | 'FAIL';
  liveness_score: number | null;
  face_match_status: 'PASS' | 'UNCERTAIN' | 'FAIL';
  face_match_score: number | null;
  quality_status: 'PASS' | 'FAIL';
  quality_details: Record<string, unknown>;
  anti_spoof_details: Record<string, unknown>;
  decision: 'VERIFIED' | 'MANUAL_REVIEW' | 'NOT_VERIFIED';
  review_reason: string | null;
  model_version: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface VerificationAuditLogRecord {
  id: string;
  user_id: string;
  session_id: string | null;
  actor_id: string | null;
  event_type: string;
  timestamp: string;
  metadata: Record<string, unknown>;
}

export interface VerificationDatabase {
  createSession(data: Omit<VerificationSessionRecord, 'id' | 'created_at' | 'updated_at'>): Promise<VerificationSessionRecord>;
  getSessionById(sessionId: string): Promise<VerificationSessionRecord | null>;
  getLatestSessionForUser(userId: string): Promise<VerificationSessionRecord | null>;
  updateSession(sessionId: string, patch: Partial<VerificationSessionRecord>): Promise<VerificationSessionRecord>;
  createMedia(data: Omit<VerificationMediaRecord, 'id' | 'created_at' | 'deleted_at'>): Promise<VerificationMediaRecord>;
  getMediaBySessionId(sessionId: string): Promise<VerificationMediaRecord | null>;
  getMediaById(mediaId: string): Promise<VerificationMediaRecord | null>;
  markMediaDeleted(mediaId: string): Promise<void>;
  getExpiredMedia(nowIso: string): Promise<VerificationMediaRecord[]>;
  upsertResult(data: Omit<VerificationResultRecord, 'id' | 'created_at'>): Promise<VerificationResultRecord>;
  getResultBySessionId(sessionId: string): Promise<VerificationResultRecord | null>;
  listPendingAdminSessions(): Promise<Array<{ session: VerificationSessionRecord; result: VerificationResultRecord | null; media: VerificationMediaRecord | null }>>;
  getUserProfilePhotoPaths(userId: string): Promise<string[]>;
  markUserVerified(userId: string, verifiedAt: string): Promise<void>;
  createNotification(userId: string, title: string, body: string): Promise<void>;
  logAudit(entry: Omit<VerificationAuditLogRecord, 'id' | 'timestamp'>): Promise<void>;
  listAuditLogsForSession(sessionId: string): Promise<VerificationAuditLogRecord[]>;
  deleteAllUserVerificationData(userId: string): Promise<string[]>;
  isAdminUser(userId: string): Promise<boolean>;
}

export class InMemoryVerificationDatabase implements VerificationDatabase {
  sessions = new Map<string, VerificationSessionRecord>();
  media = new Map<string, VerificationMediaRecord>();
  results = new Map<string, VerificationResultRecord>();
  auditLogs: VerificationAuditLogRecord[] = [];
  adminUsers = new Set<string>();
  profilePhotos = new Map<string, string[]>();
  verifiedUsers = new Set<string>();

  async createSession(data: Omit<VerificationSessionRecord, 'id' | 'created_at' | 'updated_at'>) {
    const now = new Date().toISOString();
    const record: VerificationSessionRecord = {
      ...data,
      id: crypto.randomUUID(),
      created_at: now,
      updated_at: now,
    };
    this.sessions.set(record.id, record);
    return record;
  }

  async getSessionById(sessionId: string) {
    return this.sessions.get(sessionId) ?? null;
  }

  async getLatestSessionForUser(userId: string) {
    const list = Array.from(this.sessions.values())
      .filter((s) => s.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return list[0] ?? null;
  }

  async updateSession(sessionId: string, patch: Partial<VerificationSessionRecord>) {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error('Session not found');
    const updated: VerificationSessionRecord = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  async createMedia(data: Omit<VerificationMediaRecord, 'id' | 'created_at' | 'deleted_at'>) {
    const record: VerificationMediaRecord = {
      ...data,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      deleted_at: null,
    };
    this.media.set(record.id, record);
    return record;
  }

  async getMediaBySessionId(sessionId: string) {
    return (
      Array.from(this.media.values()).find(
        (m) => m.session_id === sessionId && m.deleted_at === null
      ) ?? null
    );
  }

  async getMediaById(mediaId: string) {
    return this.media.get(mediaId) ?? null;
  }

  async markMediaDeleted(mediaId: string) {
    const m = this.media.get(mediaId);
    if (m) {
      this.media.set(mediaId, { ...m, deleted_at: new Date().toISOString() });
    }
  }

  async getExpiredMedia(nowIso: string) {
    return Array.from(this.media.values()).filter(
      (m) => m.deleted_at === null && m.expires_at <= nowIso
    );
  }

  async upsertResult(data: Omit<VerificationResultRecord, 'id' | 'created_at'>) {
    const existing = Array.from(this.results.values()).find((r) => r.session_id === data.session_id);
    const record: VerificationResultRecord = {
      ...data,
      id: existing?.id ?? crypto.randomUUID(),
      created_at: existing?.created_at ?? new Date().toISOString(),
    };
    this.results.set(record.id, record);
    return record;
  }

  async getResultBySessionId(sessionId: string) {
    return Array.from(this.results.values()).find((r) => r.session_id === sessionId) ?? null;
  }

  async listPendingAdminSessions() {
    const list = Array.from(this.sessions.values())
      .filter((s) => s.status === 'MANUAL_REVIEW' || s.status === 'PROCESSING')
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    return list.map((session) => ({
      session,
      result: Array.from(this.results.values()).find((r) => r.session_id === session.id) ?? null,
      media: Array.from(this.media.values()).find((m) => m.session_id === session.id && !m.deleted_at) ?? null,
    }));
  }

  async getUserProfilePhotoPaths(userId: string) {
    return this.profilePhotos.get(userId) ?? [];
  }

  async markUserVerified(userId: string, _verifiedAt: string) {
    this.verifiedUsers.add(userId);
  }

  async createNotification() {
    return;
  }

  async logAudit(entry: Omit<VerificationAuditLogRecord, 'id' | 'timestamp'>) {
    this.auditLogs.push({
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    });
  }

  async listAuditLogsForSession(sessionId: string) {
    return this.auditLogs.filter((l) => l.session_id === sessionId);
  }

  async deleteAllUserVerificationData(userId: string) {
    const keys: string[] = [];
    for (const [id, m] of this.media.entries()) {
      if (m.user_id === userId) {
        keys.push(m.storage_key);
        this.media.delete(id);
      }
    }
    for (const [id, r] of this.results.entries()) {
      if (r.user_id === userId) this.results.delete(id);
    }
    for (const [id, s] of this.sessions.entries()) {
      if (s.user_id === userId) this.sessions.delete(id);
    }
    await this.logAudit({
      user_id: userId,
      session_id: null,
      actor_id: userId,
      event_type: 'user.biometric_data_deleted',
      metadata: { deleted_media_count: keys.length },
    });
    return keys;
  }

  async isAdminUser(userId: string) {
    return this.adminUsers.has(userId);
  }
}

export class SupabaseVerificationDatabase implements VerificationDatabase {
  private client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  }

  async createSession(data: Omit<VerificationSessionRecord, 'id' | 'created_at' | 'updated_at'>) {
    const { data: row, error } = await this.client
      .from('verification_sessions')
      .insert(data)
      .select('*')
      .single();
    if (error || !row) throw new Error(error?.message || 'Failed to create verification session');
    return row as VerificationSessionRecord;
  }

  async getSessionById(sessionId: string) {
    const { data } = await this.client
      .from('verification_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();
    return (data as VerificationSessionRecord) ?? null;
  }

  async getLatestSessionForUser(userId: string) {
    const { data } = await this.client
      .from('verification_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as VerificationSessionRecord) ?? null;
  }

  async updateSession(sessionId: string, patch: Partial<VerificationSessionRecord>) {
    const { data, error } = await this.client
      .from('verification_sessions')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', sessionId)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to update session');
    return data as VerificationSessionRecord;
  }

  async createMedia(data: Omit<VerificationMediaRecord, 'id' | 'created_at' | 'deleted_at'>) {
    const { data: row, error } = await this.client
      .from('verification_media')
      .insert(data)
      .select('*')
      .single();
    if (error || !row) throw new Error(error?.message || 'Failed to store media metadata');
    return row as VerificationMediaRecord;
  }

  async getMediaBySessionId(sessionId: string) {
    const { data } = await this.client
      .from('verification_media')
      .select('*')
      .eq('session_id', sessionId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as VerificationMediaRecord) ?? null;
  }

  async getMediaById(mediaId: string) {
    const { data } = await this.client
      .from('verification_media')
      .select('*')
      .eq('id', mediaId)
      .maybeSingle();
    return (data as VerificationMediaRecord) ?? null;
  }

  async markMediaDeleted(mediaId: string) {
    await this.client
      .from('verification_media')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', mediaId);
  }

  async getExpiredMedia(nowIso: string) {
    const { data } = await this.client
      .from('verification_media')
      .select('*')
      .is('deleted_at', null)
      .lte('expires_at', nowIso)
      .limit(100);
    return (data as VerificationMediaRecord[]) ?? [];
  }

  async upsertResult(data: Omit<VerificationResultRecord, 'id' | 'created_at'>) {
    const { data: row, error } = await this.client
      .from('verification_results')
      .upsert(data, { onConflict: 'session_id' })
      .select('*')
      .single();
    if (error || !row) throw new Error(error?.message || 'Failed to save verification result');
    return row as VerificationResultRecord;
  }

  async getResultBySessionId(sessionId: string) {
    const { data } = await this.client
      .from('verification_results')
      .select('*')
      .eq('session_id', sessionId)
      .maybeSingle();
    return (data as VerificationResultRecord) ?? null;
  }

  async listPendingAdminSessions() {
    const { data: sessions } = await this.client
      .from('verification_sessions')
      .select('*')
      .in('status', ['MANUAL_REVIEW', 'PROCESSING'])
      .order('created_at', { ascending: true })
      .limit(50);

    const list = (sessions as VerificationSessionRecord[]) ?? [];
    return Promise.all(
      list.map(async (session) => ({
        session,
        result: await this.getResultBySessionId(session.id),
        media: await this.getMediaBySessionId(session.id),
      }))
    );
  }

  async getUserProfilePhotoPaths(userId: string) {
    const { data, error } = await this.client
      .from('user_photos')
      .select('storage_path')
      .eq('user_id', userId)
      .order('is_primary', { ascending: false })
      .order('position', { ascending: true })
      .limit(6);
    if (error) {
      console.error('[SupabaseVerificationDatabase] getUserProfilePhotoPaths error:', error.message);
      return [];
    }
    return ((data as Array<{ storage_path: string }>) ?? []).map((r) => r.storage_path).filter(Boolean);
  }

  async markUserVerified(userId: string, verifiedAt: string) {
    await Promise.all([
      this.client.from('profile_verifications').upsert(
        { user_id: userId, selfie_verified: true, verified_at: verifiedAt, updated_at: verifiedAt },
        { onConflict: 'user_id' }
      ),
      this.client
        .from('profiles')
        .update({ is_verified: true, verification_level: 'selfie' })
        .eq('id', userId),
    ]);
  }

  async createNotification(userId: string, title: string, body: string) {
    await this.client.from('notifications').insert({
      user_id: userId,
      type: 'verification',
      title,
      body,
    });
  }

  async logAudit(entry: Omit<VerificationAuditLogRecord, 'id' | 'timestamp'>) {
    await this.client.from('verification_audit_logs').insert(entry);
  }

  async listAuditLogsForSession(sessionId: string) {
    const { data } = await this.client
      .from('verification_audit_logs')
      .select('*')
      .eq('session_id', sessionId)
      .order('timestamp', { ascending: false });
    return (data as VerificationAuditLogRecord[]) ?? [];
  }

  async deleteAllUserVerificationData(userId: string) {
    const { data: mediaRows } = await this.client
      .from('verification_media')
      .select('storage_key')
      .eq('user_id', userId);
    const keys = ((mediaRows as Array<{ storage_key: string }>) ?? []).map((m) => m.storage_key);

    await this.client.from('verification_results').delete().eq('user_id', userId);
    await this.client.from('verification_media').delete().eq('user_id', userId);
    await this.client.from('verification_sessions').delete().eq('user_id', userId);
    await this.logAudit({
      user_id: userId,
      session_id: null,
      actor_id: userId,
      event_type: 'user.biometric_data_deleted',
      metadata: { deleted_media_count: keys.length },
    });
    return keys;
  }

  async isAdminUser(userId: string) {
    const { data } = await this.client
      .from('admin_roles')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();
    return Boolean(data?.role);
  }
}

export function createDatabase(): VerificationDatabase {
  if (env.NODE_ENV !== 'test' && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return new SupabaseVerificationDatabase(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  return new InMemoryVerificationDatabase();
}
