-- ============================================================================
-- Aalo Dating Platform - 0018 Tinder-Style AI Selfie Verification System (v2)
-- ============================================================================
-- Preserves existing profile_verifications, verification_requests, and profiles
-- while adding dedicated session, encrypted media, AI result, and audit tables.

-- 1. Verification Sessions
CREATE TABLE IF NOT EXISTS public.verification_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (status IN (
      'NOT_STARTED',
      'IN_PROGRESS',
      'PROCESSING',
      'MANUAL_REVIEW',
      'VERIFIED',
      'FAILED',
      'EXPIRED'
    )),
  challenges jsonb NOT NULL DEFAULT '[]'::jsonb,
  consent_accepted_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  completed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (timezone('utc', now()) + INTERVAL '30 minutes'),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  failure_reason text,
  ip_hash text,
  user_agent_hash text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_verification_sessions_user_status
  ON public.verification_sessions (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_verification_sessions_expires
  ON public.verification_sessions (expires_at)
  WHERE status IN ('NOT_STARTED', 'IN_PROGRESS');

-- 2. Verification Media (Temporary Encrypted Biometric Media)
CREATE TABLE IF NOT EXISTS public.verification_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('video/webm', 'video/mp4', 'image/jpeg', 'image/png', 'image/webp')),
  byte_size integer NOT NULL CHECK (byte_size > 0),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  sha256_hash text NOT NULL,
  encryption_iv text NOT NULL,
  encryption_tag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  expires_at timestamptz NOT NULL DEFAULT (timezone('utc', now()) + INTERVAL '24 hours'),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_verification_media_session
  ON public.verification_media (session_id);

CREATE INDEX IF NOT EXISTS idx_verification_media_retention
  ON public.verification_media (expires_at)
  WHERE deleted_at IS NULL;

-- 3. Verification Results (No raw biometric embeddings stored publicly)
CREATE TABLE IF NOT EXISTS public.verification_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL UNIQUE REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  liveness_status text NOT NULL CHECK (liveness_status IN ('PASS', 'UNCERTAIN', 'FAIL')),
  liveness_score double precision CHECK (liveness_score >= 0.0 AND liveness_score <= 1.0),
  face_match_status text NOT NULL CHECK (face_match_status IN ('PASS', 'UNCERTAIN', 'FAIL')),
  face_match_score double precision CHECK (face_match_score >= 0.0 AND face_match_score <= 1.0),
  quality_status text NOT NULL CHECK (quality_status IN ('PASS', 'FAIL')),
  quality_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  anti_spoof_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text NOT NULL CHECK (decision IN ('VERIFIED', 'MANUAL_REVIEW', 'NOT_VERIFIED')),
  review_reason text,
  model_version text NOT NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_verification_results_decision_created
  ON public.verification_results (decision, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_verification_results_user
  ON public.verification_results (user_id, created_at DESC);

-- 4. Verification Audit Logs (Strictly no raw biometric vectors or media)
CREATE TABLE IF NOT EXISTS public.verification_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.verification_sessions(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  timestamp timestamptz NOT NULL DEFAULT timezone('utc', now()),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_verification_audit_user_time
  ON public.verification_audit_logs (user_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_verification_audit_session
  ON public.verification_audit_logs (session_id, timestamp DESC);

-- 5. Enable Row Level Security
ALTER TABLE public.verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_audit_logs ENABLE ROW LEVEL SECURITY;

-- RLS Policies: Users can read their own sessions & results; admins can read all
DROP POLICY IF EXISTS "Users read own verification sessions or admin" ON public.verification_sessions;
CREATE POLICY "Users read own verification sessions or admin"
  ON public.verification_sessions FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users read own verification media metadata or admin" ON public.verification_media;
CREATE POLICY "Users read own verification media metadata or admin"
  ON public.verification_media FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users read own verification results or admin" ON public.verification_results;
CREATE POLICY "Users read own verification results or admin"
  ON public.verification_results FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins read verification audit logs" ON public.verification_audit_logs;
CREATE POLICY "Admins read verification audit logs"
  ON public.verification_audit_logs FOR SELECT
  USING (public.is_admin());

-- 6. Private Storage Bucket for Temporary Verification Videos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'verification-videos',
  'verification-videos',
  false,
  26214400,
  ARRAY['video/webm', 'video/mp4', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users upload own verification video" ON storage.objects;
CREATE POLICY "Users upload own verification video"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Owner or admin read verification video" ON storage.objects;
CREATE POLICY "Owner or admin read verification video"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-videos'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

DROP POLICY IF EXISTS "Owner or admin delete verification video" ON storage.objects;
CREATE POLICY "Owner or admin delete verification video"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'verification-videos'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

-- 7. Admin Review RPC for v2 Verification Sessions
CREATE OR REPLACE FUNCTION public.admin_review_verification_session(
  p_session_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.verification_sessions%ROWTYPE;
  v_now timestamptz := timezone('utc', now());
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  IF p_decision NOT IN ('VERIFIED', 'NOT_VERIFIED') THEN
    RAISE EXCEPTION 'Invalid decision: %', p_decision;
  END IF;

  SELECT * INTO v_session
  FROM public.verification_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification session not found';
  END IF;

  UPDATE public.verification_sessions
  SET status = CASE WHEN p_decision = 'VERIFIED' THEN 'VERIFIED' ELSE 'FAILED' END,
      completed_at = COALESCE(completed_at, v_now),
      failure_reason = CASE WHEN p_decision = 'NOT_VERIFIED' THEN p_reason ELSE NULL END,
      updated_at = v_now
  WHERE id = p_session_id;

  UPDATE public.verification_results
  SET decision = p_decision,
      review_reason = COALESCE(p_reason, review_reason),
      reviewed_by = auth.uid(),
      reviewed_at = v_now
  WHERE session_id = p_session_id;

  IF p_decision = 'VERIFIED' THEN
    INSERT INTO public.profile_verifications (user_id, selfie_verified, verified_at, updated_at)
    VALUES (v_session.user_id, true, v_now, v_now)
    ON CONFLICT (user_id) DO UPDATE
      SET selfie_verified = true,
          verified_at = v_now,
          updated_at = v_now;

    UPDATE public.profiles
    SET is_verified = true,
        verification_level = 'selfie'
    WHERE id = v_session.user_id;

    INSERT INTO public.notifications (user_id, type, title, body)
    VALUES (
      v_session.user_id,
      'verification',
      'Profile Verified!',
      'Your selfie verification has been approved. Your verified badge is now active.'
    );
  ELSE
    INSERT INTO public.notifications (user_id, type, title, body)
    VALUES (
      v_session.user_id,
      'verification',
      'Verification Update',
      COALESCE(p_reason, 'We could not verify your profile from the submitted video. Please try again.')
    );
  END IF;

  INSERT INTO public.verification_audit_logs (user_id, session_id, actor_id, event_type, metadata)
  VALUES (
    v_session.user_id,
    p_session_id,
    auth.uid(),
    CASE WHEN p_decision = 'VERIFIED' THEN 'admin.approved' ELSE 'admin.rejected' END,
    jsonb_build_object('reason', p_reason)
  );
END;
$$;

-- 8. User Biometric Data Deletion RPC (Privacy & GDPR/BIPA compliance)
CREATE OR REPLACE FUNCTION public.delete_user_verification_data(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized biometric data deletion attempt';
  END IF;

  UPDATE public.verification_media
  SET deleted_at = timezone('utc', now())
  WHERE user_id = p_user_id AND deleted_at IS NULL;

  DELETE FROM public.verification_results WHERE user_id = p_user_id;
  DELETE FROM public.verification_sessions WHERE user_id = p_user_id;

  INSERT INTO public.verification_audit_logs (user_id, actor_id, event_type, metadata)
  VALUES (
    p_user_id,
    auth.uid(),
    'user.biometric_data_deleted',
    jsonb_build_object('deleted_at', timezone('utc', now()))
  );
END;
$$;

-- 9. Explicit Role Grants for Supabase service_role and authenticated users
GRANT USAGE ON SCHEMA public TO service_role, authenticated;
GRANT ALL ON TABLE
  public.verification_sessions,
  public.verification_media,
  public.verification_results,
  public.verification_audit_logs,
  public.user_photos,
  public.profiles,
  public.profile_verifications,
  public.notifications,
  public.admin_roles
TO service_role;

GRANT SELECT ON TABLE
  public.verification_sessions,
  public.verification_media,
  public.verification_results
TO authenticated;
