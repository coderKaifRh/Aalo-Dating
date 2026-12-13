-- ============================================================================
-- Aalo Dating Platform - Admin Account Setup
-- Run this in your Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- OPTION A: Promote an EXISTING registered user to super_admin
-- Replace 'your-admin@email.com' with the exact email you registered with:
INSERT INTO public.admin_roles (user_id, role)
SELECT id, 'super_admin'
FROM auth.users
WHERE lower(email) = lower('your-admin@email.com')
ON CONFLICT (user_id) DO UPDATE SET role = 'super_admin';

-- OPTION B: If you haven't registered that email yet:
-- 1. Sign up normally on /register (or create the user in Supabase Auth -> Users with Auto Confirm).
-- 2. Then run Option A above with that email.
-- 3. When you log in at /login with that email & password, the app will
--    automatically recognize your admin role and open /app/admin.
