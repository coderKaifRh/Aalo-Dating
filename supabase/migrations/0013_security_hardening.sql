-- ============================================================================
-- Aalo Dating Platform - 0013 Security Hardening & Video Call Removal
-- ============================================================================

-- 1. Remove video calling artifacts & update feature flags
DROP TABLE IF EXISTS public.call_signals CASCADE;

UPDATE public.platform_settings
SET value = value - 'video_calling',
    updated_at = timezone('utc', now())
WHERE key = 'feature_flags' AND value ? 'video_calling';

-- 2. Prevent self-verification & self-unbanning on public.profiles
CREATE OR REPLACE FUNCTION public.protect_profile_security_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_admin(v_uid) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_verified := false;
      NEW.verification_level := 'none';
      NEW.account_status := 'active';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
         OR NEW.verification_level IS DISTINCT FROM OLD.verification_level
         OR NEW.account_status IS DISTINCT FROM OLD.account_status THEN
        RAISE EXCEPTION 'Unauthorized modification of protected profile fields';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_security_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_security_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_security_fields();

-- 3. Prevent photo moderation bypass & arbitrary storage_path injection on public.user_photos
CREATE OR REPLACE FUNCTION public.protect_user_photos_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_admin(v_uid) THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.storage_path NOT LIKE (v_uid::text || '/%')
         OR position('..' in NEW.storage_path) > 0 THEN
        RAISE EXCEPTION 'Invalid photo storage path';
      END IF;
      NEW.moderation_status := 'approved';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
         OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
        RAISE EXCEPTION 'Unauthorized modification of photo metadata';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_photos_fields ON public.user_photos;
CREATE TRIGGER trg_protect_user_photos_fields
  BEFORE INSERT OR UPDATE ON public.user_photos
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_photos_fields();

-- 4. Prevent message content/conversation tampering on soft-delete
CREATE OR REPLACE FUNCTION public.protect_message_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_admin(v_uid) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.content IS DISTINCT FROM OLD.content
       OR NEW.message_type IS DISTINCT FROM OLD.message_type
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Messages cannot be modified after sending; only soft-delete is allowed';
    END IF;
    IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Deleted timestamp cannot be modified';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_message_update ON public.messages;
CREATE TRIGGER trg_protect_message_update
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.protect_message_update();

DROP POLICY IF EXISTS "Senders soft-delete own messages" ON public.messages;
CREATE POLICY "Senders soft-delete own messages" ON public.messages FOR UPDATE
  USING (auth.uid() = sender_id AND public.is_active_match_participant(conversation_id))
  WITH CHECK (auth.uid() = sender_id AND public.is_active_match_participant(conversation_id));

-- 5. Enforce swipes go exclusively through perform_swipe() RPC
DROP POLICY IF EXISTS "Users insert own swipes" ON public.swipes;

-- 6. Tighten reports INSERT policy & notifications UPDATE policy
DROP POLICY IF EXISTS "Users create reports" ON public.reports;
CREATE POLICY "Users create reports" ON public.reports FOR INSERT
  WITH CHECK (
    auth.uid() = reporter_id
    AND reporter_id <> reported_user_id
    AND status = 'open'
    AND reviewed_by IS NULL
    AND resolution_notes IS NULL
  );

CREATE OR REPLACE FUNCTION public.protect_notification_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_admin(v_uid) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
       OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Only notification read status may be updated';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_notification_update ON public.notifications;
CREATE TRIGGER trg_protect_notification_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_update();

-- 7. Harden profile-photos visibility helper (require active viewer, respect blocks & incognito)
CREATE OR REPLACE FUNCTION public.is_profile_photo_visible(p_owner_id text, p_viewer_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.profiles viewer ON viewer.id = p_viewer_id
    LEFT JOIN public.user_privacy_settings ups ON ups.user_id = p.id
    WHERE p.id::text = p_owner_id
      AND p.account_status = 'active'
      AND viewer.account_status = 'active'
      AND NOT public.is_blocked(p_viewer_id, p.id)
      AND (
        NOT COALESCE(ups.incognito_mode, false)
        OR public.is_matched_with(p.id, p_viewer_id)
        OR EXISTS (
          SELECT 1 FROM public.swipes s
          WHERE s.swiper_id = p.id
            AND s.swiped_id = p_viewer_id
            AND s.direction IN ('like', 'super_like')
            AND NOT s.is_rewound
        )
      )
  );
$$;

-- 8. Harden RPCs: require active account & verified email in get_incoming_likes, rewind_last_swipe, activate_boost
CREATE OR REPLACE FUNCTION public.get_incoming_likes()
RETURNS TABLE (
  id uuid,
  display_name text,
  age integer,
  gender text,
  bio text,
  city text,
  country_code text,
  is_verified boolean,
  super_liked_me boolean,
  liked_at timestamptz,
  photos jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_email_verified(v_uid) THEN
    RAISE EXCEPTION 'Email verification required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = v_uid AND account_status = 'active') THEN
    RAISE EXCEPTION 'Active profile required';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.display_name,
    CASE WHEN COALESCE(ups.hide_age, false) THEN NULL ELSE date_part('year', age(p.date_of_birth))::integer END AS age,
    p.gender,
    p.bio,
    p.city,
    p.country_code,
    p.is_verified,
    (s.direction = 'super_like') AS super_liked_me,
    s.created_at AS liked_at,
    COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'position', ph.position, 'is_primary', ph.is_primary) ORDER BY ph.position)
       FROM public.user_photos ph WHERE ph.user_id = p.id AND ph.moderation_status = 'approved'),
      '[]'::jsonb
    ) AS photos
  FROM public.swipes s
  JOIN public.profiles p ON p.id = s.swiper_id
  LEFT JOIN public.user_privacy_settings ups ON ups.user_id = p.id
  WHERE s.swiped_id = v_uid
    AND s.direction IN ('like', 'super_like')
    AND NOT s.is_rewound
    AND p.account_status = 'active'
    AND NOT public.is_blocked(v_uid, p.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.swipes s2
      WHERE s2.swiper_id = v_uid AND s2.swiped_id = p.id AND NOT s2.is_rewound
    )
  ORDER BY (s.direction = 'super_like') DESC, s.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.rewind_last_swipe()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_swipe RECORD;
  v_match RECORD;
  v_msg_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_email_verified(v_uid) THEN
    RAISE EXCEPTION 'Email verification required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active') THEN
    RAISE EXCEPTION 'Active profile required';
  END IF;

  SELECT * INTO v_swipe
  FROM public.swipes
  WHERE swiper_id = v_uid AND NOT is_rewound
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('rewound', false, 'reason', 'No eligible swipe to rewind');
  END IF;

  SELECT m.* INTO v_match
  FROM public.matches m
  WHERE m.status = 'active'
    AND ((m.user_a_id = v_uid AND m.user_b_id = v_swipe.swiped_id)
      OR (m.user_b_id = v_uid AND m.user_a_id = v_swipe.swiped_id));

  IF FOUND THEN
    SELECT count(*) INTO v_msg_count
    FROM public.messages msg
    JOIN public.conversations c ON c.id = msg.conversation_id
    WHERE c.match_id = v_match.id;

    IF v_msg_count > 0 THEN
      RETURN jsonb_build_object('rewound', false, 'reason', 'Cannot rewind a match with existing messages');
    END IF;

    DELETE FROM public.matches WHERE id = v_match.id;
  END IF;

  UPDATE public.swipes SET is_rewound = true WHERE id = v_swipe.id;
  DELETE FROM public.super_likes WHERE swipe_id = v_swipe.id;

  RETURN jsonb_build_object(
    'rewound', true,
    'swiped_id', v_swipe.swiped_id,
    'direction', v_swipe.direction
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_boost()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing RECORD;
  v_new_boost RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_email_verified(v_uid) THEN
    RAISE EXCEPTION 'Email verification required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND account_status = 'active') THEN
    RAISE EXCEPTION 'Active profile required';
  END IF;

  UPDATE public.boosts
  SET status = 'expired'
  WHERE user_id = v_uid AND status = 'active' AND expires_at <= timezone('utc', now());

  SELECT * INTO v_existing
  FROM public.boosts
  WHERE user_id = v_uid
    AND (status = 'active' OR activated_at > timezone('utc', now()) - INTERVAL '60 minutes')
  ORDER BY activated_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'activated', false,
      'reason', CASE WHEN v_existing.status = 'active' THEN 'Boost already active' ELSE 'Boost cooldown active (1 per hour)' END,
      'expires_at', v_existing.expires_at
    );
  END IF;

  INSERT INTO public.boosts (user_id, expires_at, status)
  VALUES (v_uid, timezone('utc', now()) + INTERVAL '30 minutes', 'active')
  RETURNING * INTO v_new_boost;

  RETURN jsonb_build_object(
    'activated', true,
    'boost_id', v_new_boost.id,
    'expires_at', v_new_boost.expires_at
  );
END;
$$;
