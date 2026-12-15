import crypto from 'node:crypto';
import { env } from '../config/env.js';

const ALGO = 'aes-256-gcm';

function getKeyBuffer(): Buffer {
  return Buffer.from(env.BIOMETRIC_ENCRYPTION_KEY, 'hex');
}

export interface EncryptedPayload {
  ciphertext: Buffer;
  ivHex: string;
  tagHex: string;
  sha256Hex: string;
}

export function encryptBiometricBuffer(plain: Buffer): EncryptedPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sha256Hex = crypto.createHash('sha256').update(plain).digest('hex');

  return {
    ciphertext: encrypted,
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    sha256Hex,
  };
}

export function decryptBiometricBuffer(ciphertext: Buffer, ivHex: string, tagHex: string): Buffer {
  const decipher = crypto.createDecipheriv(ALGO, getKeyBuffer(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function hashIdentifier(value: string): string {
  return crypto.createHmac('sha256', env.SESSION_SECRET).update(value).digest('hex');
}
