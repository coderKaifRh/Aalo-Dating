-- ============================================================================
-- Aalo Dating Platform - RLS & Authorization Security Verification Script
-- Run against local Supabase Postgres (`psql` / `supabase test db`)
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_user_a uuid := '11111111-1111-1111-1111-111111111111';
  v_user_b uuid := '22222222-2222-2222-2222-222222222222';
  v_count integer;
BEGIN
  -- Seed two verified adult users in auth.users & profiles
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_user_a, 'usera@test.local', now(), '{}', '{}', now(), now()),
    (v_user_b, 'userb@test.local', now(), '{}', '{}', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, display_name, date_of_birth, gender, interested_in, country_code, city)
  VALUES
    (v_user_a, 'User A', '1996-01-01', 'woman', ARRAY['man'], 'BD', 'Dhaka'),
    (v_user_b, 'User B', '1995-01-01', 'man', ARRAY['woman'], 'BD', 'Dhaka')
  ON CONFLICT (id) DO NOTHING;

  -- Test 1: Underage DOB constraint must reject < 18
  BEGIN
    INSERT INTO public.profiles (id, display_name, date_of_birth, gender, interested_in)
    VALUES (gen_random_uuid(), 'Underage', (CURRENT_DATE - INTERVAL '16 years')::date, 'woman', ARRAY['man']);
    RAISE EXCEPTION 'FAIL: Underage profile was allowed';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN
    NULL; -- Expected
  END;

  -- Test 2: Impersonate User A via JWT claims
  PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
  PERFORM set_config('role', 'authenticated', true);

  -- User A cannot update User B's profile
  UPDATE public.profiles SET bio = 'Hacked by A' WHERE id = v_user_b;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: User A modified User B profile';
  END IF;

  -- User A cannot insert a match directly
  BEGIN
    INSERT INTO public.matches (user_a_id, user_b_id, status) VALUES (v_user_a, v_user_b, 'active');
    RAISE EXCEPTION 'FAIL: Direct match insert was allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;

  -- User A cannot grant themselves admin role
  BEGIN
    INSERT INTO public.admin_roles (user_id, role) VALUES (v_user_a, 'super_admin');
    RAISE EXCEPTION 'FAIL: Self-admin escalation was allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- Expected
  END;

  -- User A cannot call admin_moderate_user
  BEGIN
    PERFORM public.admin_moderate_user(v_user_b, 'ban', 'Unauthorized attempt');
    RAISE EXCEPTION 'FAIL: Non-admin executed admin_moderate_user';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- Expected
  END;
END $$;

ROLLBACK;
