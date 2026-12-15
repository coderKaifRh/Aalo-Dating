-- ============================================================================
-- Aalo Dating Platform - 0019 Free-Tier Supabase Fallback RLS Policies
-- ============================================================================
-- Allows authenticated users to create/update their own IN_PROGRESS/PROCESSING
-- verification_sessions and verification_media metadata when using the
-- serverless Supabase Edge Function fallback, while strictly forbidding users
-- from ever setting status = 'VERIFIED' or writing verification_results.

DROP POLICY IF EXISTS "Users create own in-progress verification session" ON public.verification_sessions;
CREATE POLICY "Users create own in-progress verification session"
  ON public.verification_sessions FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND status IN ('NOT_STARTED', 'IN_PROGRESS')
  );

DROP POLICY IF EXISTS "Users submit own verification session to processing" ON public.verification_sessions;
CREATE POLICY "Users submit own verification session to processing"
  ON public.verification_sessions FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    AND status IN ('NOT_STARTED', 'IN_PROGRESS')
  )
  WITH CHECK (
    auth.uid() = user_id
    AND status IN ('IN_PROGRESS', 'PROCESSING', 'EXPIRED')
  );

DROP POLICY IF EXISTS "Users insert own verification media metadata" ON public.verification_media;
CREATE POLICY "Users insert own verification media metadata"
  ON public.verification_media FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own verification sessions" ON public.verification_sessions;
CREATE POLICY "Users delete own verification sessions"
  ON public.verification_sessions FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
