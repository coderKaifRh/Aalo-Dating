import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { decryptBiometricBuffer, encryptBiometricBuffer } from './cryptoService.js';

const LOCAL_PRIVATE_STORE = path.resolve(process.cwd(), '.private-biometric-store');
const VIDEO_BUCKET = 'verification-videos';
const PROFILE_BUCKET = 'profile-photos';

export class StorageService {
  private supabase: SupabaseClient | null = null;

  constructor() {
    if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
      this.supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false },
      });
    }
  }

  async storeEncryptedBiometricMedia(
    userId: string,
    sessionId: string,
    plainBuffer: Buffer,
    ext: string
  ): Promise<{ storageKey: string; ivHex: string; tagHex: string; sha256Hex: string }> {
    const encrypted = encryptBiometricBuffer(plainBuffer);
    const storageKey = `${userId}/${sessionId}/${crypto.randomUUID()}.${ext}.enc`;

    if (this.supabase) {
      const { error } = await this.supabase.storage
        .from(VIDEO_BUCKET)
        .upload(storageKey, encrypted.ciphertext, {
          contentType: 'application/octet-stream',
          upsert: false,
        });
      if (!error) {
        return {
          storageKey,
          ivHex: encrypted.ivHex,
          tagHex: encrypted.tagHex,
          sha256Hex: encrypted.sha256Hex,
        };
      }
    }

    // Encrypted local private fallback (never exposed via static HTTP)
    const fullPath = path.join(LOCAL_PRIVATE_STORE, storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, encrypted.ciphertext);

    return {
      storageKey,
      ivHex: encrypted.ivHex,
      tagHex: encrypted.tagHex,
      sha256Hex: encrypted.sha256Hex,
    };
  }

  async retrieveDecryptedBiometricMedia(
    storageKey: string,
    ivHex: string,
    tagHex: string
  ): Promise<Buffer> {
    let ciphertext: Buffer | null = null;

    if (this.supabase) {
      const { data, error } = await this.supabase.storage.from(VIDEO_BUCKET).download(storageKey);
      if (!error && data) {
        ciphertext = Buffer.from(await data.arrayBuffer());
      }
    }

    if (!ciphertext) {
      const fullPath = path.join(LOCAL_PRIVATE_STORE, storageKey);
      ciphertext = await fs.readFile(fullPath);
    }

    return decryptBiometricBuffer(ciphertext, ivHex, tagHex);
  }

  async deleteBiometricMedia(storageKey: string): Promise<void> {
    if (this.supabase) {
      await this.supabase.storage.from(VIDEO_BUCKET).remove([storageKey]).catch(() => undefined);
    }
    const fullPath = path.join(LOCAL_PRIVATE_STORE, storageKey);
    await fs.unlink(fullPath).catch(() => undefined);
  }

  async fetchUserProfilePhotos(storagePaths: string[]): Promise<Array<{ path: string; buffer: Buffer; mimeType: string }>> {
    if (!this.supabase || storagePaths.length === 0) return [];
    const results: Array<{ path: string; buffer: Buffer; mimeType: string }> = [];
    for (const p of storagePaths.slice(0, 6)) {
      const { data, error } = await this.supabase.storage.from(PROFILE_BUCKET).download(p);
      if (!error && data) {
        results.push({
          path: p,
          buffer: Buffer.from(await data.arrayBuffer()),
          mimeType: data.type || 'image/jpeg',
        });
      }
    }
    return results;
  }
}

export const storageService = new StorageService();
