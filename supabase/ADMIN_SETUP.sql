-- ============================================================================
-- Aalo Dating Platform - Admin Account Setup
-- Run this in your Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Ensure the user has a minimal row in public.profiles (required by admin_roles FK)
INSERT INTO public.profiles (
  id,
  display_name,
  date_of_birth,
  gender,
  interested_in,
  country_code,
  city,
  timezone
)
SELECT
  id,
  'Aalo Admin',
  DATE '1995-01-01',
  'other',
  ARRAY['woman', 'man'],
  'BD',
  'Dhaka',
  'Asia/Dhaka'
FROM auth.users
WHERE lower(email) = lower('your-admin@email.com')
ON CONFLICT (id) DO NOTHING;

-- 2. Promote the user to super_admin
INSERT INTO public.admin_roles (user_id, role)
SELECT id, 'super_admin'
FROM auth.users
WHERE lower(email) = lower('your-admin@email.com')
ON CONFLICT (user_id) DO UPDATE SET role = 'super_admin';
