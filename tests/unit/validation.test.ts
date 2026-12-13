import { describe, it, expect } from 'vitest';
import {
  calculateAgeFromDob,
  registerSchema,
  messageSchema,
  preferencesSchema,
  reportSchema,
} from '@/lib/validation/schemas';
import { getCountryByCode, formatLocalTimestamp } from '@/lib/config/regions';

describe('Validation & Domain Rules', () => {
  it('enforces 18+ adult age on registration', () => {
    const today = new Date();
    const underageYear = today.getUTCFullYear() - 17;
    const underageDob = `${underageYear}-01-01`;
    expect(calculateAgeFromDob(underageDob)).toBeLessThan(18);

    const res = registerSchema.safeParse({
      email: 'test@example.com',
      password: 'StrongPassword1',
      confirmPassword: 'StrongPassword1',
      displayName: 'Tariq',
      dateOfBirth: underageDob,
      gender: 'man',
      interestedIn: ['woman'],
      countryCode: 'BD',
      city: 'Dhaka',
      acceptTerms: true,
    });
    expect(res.success).toBe(false);
  });

  it('accepts valid 18+ registration data for Bangladesh', () => {
    const res = registerSchema.safeParse({
      email: 'nafisa@example.com',
      password: 'StrongPassword1',
      confirmPassword: 'StrongPassword1',
      displayName: 'Nafisa',
      dateOfBirth: '1999-05-14',
      gender: 'woman',
      interestedIn: ['man'],
      countryCode: 'BD',
      city: 'Dhaka',
      acceptTerms: true,
    });
    expect(res.success).toBe(true);
  });

  it('enforces message length limits and rejects empty messages', () => {
    expect(messageSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(messageSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false);
    expect(messageSchema.safeParse({ content: 'Hello from Dhaka!' }).success).toBe(true);
  });

  it('prevents min_age > max_age in preferences', () => {
    const bad = preferencesSchema.safeParse({
      min_age: 35,
      max_age: 25,
      max_distance_km: 50,
      interested_in: ['woman'],
      preferred_intentions: [],
      preferred_languages: [],
      only_recently_active: false,
    });
    expect(bad.success).toBe(false);
  });

  it('requires meaningful details for safety reports', () => {
    expect(reportSchema.safeParse({ category: 'harassment', details: 'short' }).success).toBe(false);
    expect(
      reportSchema.safeParse({
        category: 'spam_scam',
        details: 'User sent suspicious cryptocurrency links repeatedly.',
      }).success
    ).toBe(true);
  });

  it('resolves Bangladesh default currency and timezone', () => {
    const bd = getCountryByCode('BD');
    expect(bd.currency).toBe('BDT');
    expect(bd.defaultTimezone).toBe('Asia/Dhaka');
    expect(formatLocalTimestamp('2026-01-01T12:00:00Z', 'Asia/Dhaka')).toContain('2026');
  });
});
