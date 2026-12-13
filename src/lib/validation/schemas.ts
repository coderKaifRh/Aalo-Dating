import { z } from 'zod';

export function calculateAgeFromDob(dobString: string): number {
  const dob = new Date(dobString);
  if (Number.isNaN(dob.getTime())) return 0;
  const today = new Date();
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

export const genderEnum = z.enum(['woman', 'man', 'non_binary', 'other']);
export const intentionEnum = z.enum([
  'long_term',
  'short_term',
  'new_friends',
  'figuring_out',
  'marriage',
]);

export const registerSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(128, 'Password is too long')
      .regex(/[A-Z]/, 'Include at least one uppercase letter')
      .regex(/[a-z]/, 'Include at least one lowercase letter')
      .regex(/[0-9]/, 'Include at least one number'),
    confirmPassword: z.string(),
    displayName: z.string().trim().min(2, 'Name must be at least 2 characters').max(40),
    dateOfBirth: z.string().refine((val) => {
      const age = calculateAgeFromDob(val);
      return age >= 18 && age <= 100;
    }, 'You must be at least 18 years old to register'),
    gender: genderEnum,
    interestedIn: z.array(genderEnum).min(1, 'Select at least one preference'),
    countryCode: z.string().min(2).max(3),
    city: z.string().min(2).max(80),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms of Service and Privacy Policy' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(2).max(40),
  gender: genderEnum,
  interested_in: z.array(genderEnum).min(1),
  bio: z.string().trim().max(500),
  occupation: z.string().trim().max(80).nullable().optional(),
  education: z.string().trim().max(80).nullable().optional(),
  languages: z.array(z.string().trim().min(1).max(30)).max(10),
  relationship_intention: intentionEnum,
  height_cm: z.number().int().min(120).max(240).nullable().optional(),
  country_code: z.string().min(2).max(3),
  city: z.string().min(2).max(80),
});

export const preferencesSchema = z
  .object({
    min_age: z.number().int().min(18).max(99),
    max_age: z.number().int().min(18).max(99),
    max_distance_km: z.number().int().min(5).max(500),
    interested_in: z.array(genderEnum).min(1),
    preferred_intentions: z.array(intentionEnum),
    preferred_languages: z.array(z.string()),
    only_recently_active: z.boolean(),
  })
  .refine((d) => d.min_age <= d.max_age, {
    message: 'Minimum age cannot exceed maximum age',
    path: ['max_age'],
  });

export const messageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message cannot exceed 2000 characters'),
});

export const reportSchema = z.object({
  category: z.enum([
    'harassment',
    'fake_profile',
    'spam_scam',
    'inappropriate_content',
    'underage_concern',
    'offline_safety',
    'other',
  ]),
  details: z.string().trim().min(10, 'Please provide at least 10 characters of context').max(1000),
});
