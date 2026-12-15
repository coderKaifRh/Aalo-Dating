import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { validateMagicBytes } from '../src/middleware/validation.js';
import { decryptBiometricBuffer, encryptBiometricBuffer } from '../src/services/cryptoService.js';
import { InMemoryVerificationDatabase } from '../src/services/databaseService.js';
import { StorageService } from '../src/services/storageService.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const ADMIN_USER = '99999999-9999-4999-8999-999999999999';

const TOKENS: Record<string, { id: string; email: string }> = {
  'token-a': { id: USER_A, email: 'a@example.com' },
  'token-b': { id: USER_B, email: 'b@example.com' },
  'token-admin': { id: ADMIN_USER, email: 'admin@example.com' },
};

// Valid WebM header: 1A 45 DF A3 ...
const VALID_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x00]);

describe('Biometric Verification Server - Unit, Integration & Security Tests', () => {
  let db: InMemoryVerificationDatabase;
  let storage: StorageService;

  beforeEach(() => {
    db = new InMemoryVerificationDatabase();
    db.adminUsers.add(ADMIN_USER);
    db.profilePhotos.set(USER_A, ['user-a/photo1.jpg']);
    storage = new StorageService();
  });

  it('encrypts and decrypts biometric buffers with AES-256-GCM', () => {
    const plain = Buffer.from('sensitive-biometric-frame-bytes');
    const enc = encryptBiometricBuffer(plain);
    expect(enc.ciphertext.equals(plain)).toBe(false);
    const dec = decryptBiometricBuffer(enc.ciphertext, enc.ivHex, enc.tagHex);
    expect(dec.equals(plain)).toBe(true);
  });

  it('detects MIME spoofing via magic bytes validation', () => {
    expect(validateMagicBytes(VALID_WEBM, 'video/webm')).toBe(true);
    const fakeScript = Buffer.from('#!/bin/sh\nrm -rf /\n');
    expect(validateMagicBytes(fakeScript, 'video/webm')).toBe(false);
    expect(validateMagicBytes(fakeScript, 'image/jpeg')).toBe(false);
  });

  it('blocks unauthenticated requests (401)', async () => {
    const { app } = createApp({
      db,
      storage,
      verifyToken: async (t) => TOKENS[t] ?? null,
      disableRateLimit: true,
    });
    const res = await request(app).get('/api/verification/status');
    expect(res.status).toBe(401);
  });

  it('requires explicit consent to start a verification session', async () => {
    const { app } = createApp({
      db,
      storage,
      verifyToken: async (t) => TOKENS[t] ?? null,
      disableRateLimit: true,
    });
    const res = await request(app)
      .post('/api/verification/start')
      .set('Authorization', 'Bearer token-a')
      .send({ consentAccepted: false });
    expect(res.status).toBe(400);
  });

  it('completes start -> upload -> submit -> status -> admin approve -> data deletion', async () => {
    const { app } = createApp({
      db,
      storage,
      verifyToken: async (t) => TOKENS[t] ?? null,
      disableRateLimit: true,
    });

    // 1. Start session
    const startRes = await request(app)
      .post('/api/verification/start')
      .set('Authorization', 'Bearer token-a')
      .send({ consentAccepted: true });
    expect(startRes.status).toBe(201);
    const { sessionId, challenges } = startRes.body;
    expect(sessionId).toBeTruthy();
    expect(challenges).toHaveLength(3);

    // 2. Upload valid WebM
    const uploadRes = await request(app)
      .post('/api/verification/upload')
      .set('Authorization', 'Bearer token-a')
      .field('sessionId', sessionId)
      .field('durationMs', '4500')
      .attach('media', VALID_WEBM, { filename: 'selfie.webm', contentType: 'video/webm' });
    expect(uploadRes.status).toBe(201);

    // 3. Submit
    const submitRes = await request(app)
      .post('/api/verification/submit')
      .set('Authorization', 'Bearer token-a')
      .send({ sessionId });
    expect(submitRes.status).toBe(202);

    // Wait briefly for async queue to route to MANUAL_REVIEW (since no remote Supabase photos in unit test)
    await new Promise((r) => setTimeout(r, 80));

    // 4. Status
    const statusRes = await request(app)
      .get('/api/verification/status')
      .set('Authorization', 'Bearer token-a');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status).toBe('MANUAL_REVIEW');

    // 5. Admin pending & approve
    const pendingRes = await request(app)
      .get('/api/verification/admin/pending')
      .set('Authorization', 'Bearer token-admin');
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.items).toHaveLength(1);

    const approveRes = await request(app)
      .post(`/api/verification/admin/${sessionId}/approve`)
      .set('Authorization', 'Bearer token-admin')
      .send({ reason: 'Verified manually' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe('VERIFIED');
    expect(db.verifiedUsers.has(USER_A)).toBe(true);

    // 6. Delete biometric data
    const delRes = await request(app)
      .delete('/api/verification/data')
      .set('Authorization', 'Bearer token-a');
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
    expect(db.sessions.size).toBe(0);
  });

  it('prevents cross-user session/media access and privilege escalation', async () => {
    const { app } = createApp({
      db,
      storage,
      verifyToken: async (t) => TOKENS[t] ?? null,
      disableRateLimit: true,
    });

    const startRes = await request(app)
      .post('/api/verification/start')
      .set('Authorization', 'Bearer token-a')
      .send({ consentAccepted: true });
    const sessionId = startRes.body.sessionId;

    // User B tries to upload to User A's session
    const crossUpload = await request(app)
      .post('/api/verification/upload')
      .set('Authorization', 'Bearer token-b')
      .field('sessionId', sessionId)
      .attach('media', VALID_WEBM, { filename: 'selfie.webm', contentType: 'video/webm' });
    expect(crossUpload.status).toBe(404);

    // Non-admin tries to access admin endpoints
    const adminPending = await request(app)
      .get('/api/verification/admin/pending')
      .set('Authorization', 'Bearer token-a');
    expect(adminPending.status).toBe(403);

    const adminApprove = await request(app)
      .post(`/api/verification/admin/${sessionId}/approve`)
      .set('Authorization', 'Bearer token-a')
      .send({});
    expect(adminApprove.status).toBe(403);
  });

  it('rejects spoofed MIME uploads and expired sessions', async () => {
    const { app } = createApp({
      db,
      storage,
      verifyToken: async (t) => TOKENS[t] ?? null,
      disableRateLimit: true,
    });

    const startRes = await request(app)
      .post('/api/verification/start')
      .set('Authorization', 'Bearer token-a')
      .send({ consentAccepted: true });
    const sessionId = startRes.body.sessionId;

    // Spoofed MIME
    const spoofRes = await request(app)
      .post('/api/verification/upload')
      .set('Authorization', 'Bearer token-a')
      .field('sessionId', sessionId)
      .attach('media', Buffer.from('not-a-real-video-file'), {
        filename: 'evil.webm',
        contentType: 'video/webm',
      });
    expect(spoofRes.status).toBe(400);

    // Expire session
    await db.updateSession(sessionId, {
      expires_at: new Date(Date.now() - 10_000).toISOString(),
    });
    const expiredRes = await request(app)
      .post('/api/verification/upload')
      .set('Authorization', 'Bearer token-a')
      .field('sessionId', sessionId)
      .attach('media', VALID_WEBM, { filename: 'selfie.webm', contentType: 'video/webm' });
    expect(expiredRes.status).toBe(410);
  });
});
