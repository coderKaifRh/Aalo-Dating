-- ============================================================================
-- Aalo Dating Platform - 0005 Profile Prompts (Questions) & Hobbies
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS hobbies text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS prompts jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Update get_discovery_profiles to also return hobbies and prompts
DROP FUNCTION IF EXISTS public.get_discovery_profiles(integer, text);

CREATE OR REPLACE FUNCTION public.get_discovery_profiles(
  p_limit integer DEFAULT 20,
  p_mode text DEFAULT 'discover'
)
RETURNS TABLE (
  id uuid,
  display_name text,
  age integer,
  gender text,
  bio text,
  occupation text,
  education text,
  languages text[],
  relationship_intention text,
  height_cm integer,
  city text,
  country_code text,
  distance_km integer,
  is_verified boolean,
  verification_level text,
  is_boosted boolean,
  is_online boolean,
  last_active_at timestamptz,
  compatibility_score double precision,
  shared_interests text[],
  interests text[],
  hobbies text[],
  prompts jsonb,
  photos jsonb,
  liked_me boolean,
  super_liked_me boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_me RECORD;
  v_prefs RECORD;
  v_loc RECORD;
  v_my_age integer;
  v_my_interests text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_email_verified(v_uid) THEN
    RAISE EXCEPTION 'Email verification required';
  END IF;

  SELECT * INTO v_me FROM public.profiles WHERE profiles.id = v_uid;
  IF NOT FOUND OR v_me.account_status <> 'active' THEN
    RAISE EXCEPTION 'Active profile required';
  END IF;

  SELECT * INTO v_prefs FROM public.user_preferences WHERE user_id = v_uid;
  SELECT * INTO v_loc FROM public.discovery_locations WHERE user_id = v_uid;

  v_my_age := date_part('year', age(v_me.date_of_birth))::integer;

  SELECT COALESCE(array_agg(i.label), ARRAY[]::text[]) INTO v_my_interests
  FROM public.user_interests ui
  JOIN public.interests i ON i.id = ui.interest_id
  WHERE ui.user_id = v_uid;

  RETURN QUERY
  WITH candidate_base AS (
    SELECT
      p.id,
      p.display_name,
      date_part('year', age(p.date_of_birth))::integer AS calc_age,
      p.gender,
      p.bio,
      p.occupation,
      p.education,
      p.languages,
      p.relationship_intention,
      p.height_cm,
      p.hobbies,
      p.prompts,
      COALESCE(dl.city, p.city) AS eff_city,
      COALESCE(dl.country_code, p.country_code) AS eff_country,
      public.haversine_km(
        COALESCE(v_loc.lat_fuzzy, v_me.lat_fuzzy),
        COALESCE(v_loc.lng_fuzzy, v_me.lng_fuzzy),
        COALESCE(dl.lat_fuzzy, p.lat_fuzzy),
        COALESCE(dl.lng_fuzzy, p.lng_fuzzy)
      ) AS raw_dist_km,
      p.is_verified,
      p.verification_level,
      EXISTS (
        SELECT 1 FROM public.boosts b
        WHERE b.user_id = p.id AND b.status = 'active' AND b.expires_at > timezone('utc', now())
      ) AS boosted,
      (p.last_active_at > timezone('utc', now()) - INTERVAL '10 minutes') AS online_now,
      p.last_active_at,
      COALESCE(ups.hide_age, false) AS hide_age,
      COALESCE(ups.hide_distance, false) AS hide_distance,
      COALESCE(ups.show_online_status, true) AS show_online,
      COALESCE(ups.incognito_mode, false) AS incognito,
      EXISTS (
        SELECT 1 FROM public.swipes s_in
        WHERE s_in.swiper_id = p.id AND s_in.swiped_id = v_uid
          AND s_in.direction IN ('like', 'super_like') AND NOT s_in.is_rewound
      ) AS has_liked_me,
      EXISTS (
        SELECT 1 FROM public.swipes s_in
        WHERE s_in.swiper_id = p.id AND s_in.swiped_id = v_uid
          AND s_in.direction = 'super_like' AND NOT s_in.is_rewound
      ) AS has_super_liked_me,
      COALESCE(
        (SELECT array_agg(i.label) FROM public.user_interests ui JOIN public.interests i ON i.id = ui.interest_id WHERE ui.user_id = p.id),
        ARRAY[]::text[]
      ) AS cand_interests,
      COALESCE(
        (SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'position', ph.position, 'is_primary', ph.is_primary) ORDER BY ph.position)
         FROM public.user_photos ph WHERE ph.user_id = p.id AND ph.moderation_status = 'approved'),
        '[]'::jsonb
      ) AS cand_photos
    FROM public.profiles p
    LEFT JOIN public.user_preferences cp ON cp.user_id = p.id
    LEFT JOIN public.user_privacy_settings ups ON ups.user_id = p.id
    LEFT JOIN public.discovery_locations dl ON dl.user_id = p.id
    WHERE p.id <> v_uid
      AND p.account_status = 'active'
      AND p.gender = ANY(COALESCE(v_prefs.interested_in, v_me.interested_in))
      AND v_me.gender = ANY(COALESCE(cp.interested_in, p.interested_in))
      AND date_part('year', age(p.date_of_birth))::integer BETWEEN COALESCE(v_prefs.min_age, 18) AND COALESCE(v_prefs.max_age, 99)
      AND v_my_age BETWEEN COALESCE(cp.min_age, 18) AND COALESCE(cp.max_age, 99)
      AND NOT public.is_blocked(v_uid, p.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.swipes s
        WHERE s.swiper_id = v_uid AND s.swiped_id = p.id AND NOT s.is_rewound
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.matches m
        WHERE m.status = 'active'
          AND ((m.user_a_id = v_uid AND m.user_b_id = p.id) OR (m.user_b_id = v_uid AND m.user_a_id = p.id))
      )
      AND (
        cardinality(COALESCE(v_prefs.preferred_intentions, ARRAY[]::text[])) = 0
        OR p.relationship_intention = ANY(v_prefs.preferred_intentions)
      )
      AND (
        cardinality(COALESCE(v_prefs.preferred_languages, ARRAY[]::text[])) = 0
        OR p.languages && v_prefs.preferred_languages
      )
      AND (
        NOT COALESCE(v_prefs.only_recently_active, false)
        OR p.last_active_at > timezone('utc', now()) - INTERVAL '7 days'
      )
  )
  SELECT
    cb.id,
    cb.display_name,
    CASE WHEN cb.hide_age THEN NULL ELSE cb.calc_age END AS age,
    cb.gender,
    cb.bio,
    cb.occupation,
    cb.education,
    cb.languages,
    cb.relationship_intention,
    cb.height_cm,
    cb.eff_city AS city,
    cb.eff_country AS country_code,
    CASE WHEN cb.hide_distance THEN NULL ELSE ROUND(cb.raw_dist_km)::integer END AS distance_km,
    cb.is_verified,
    cb.verification_level,
    cb.boosted AS is_boosted,
    CASE WHEN cb.show_online THEN cb.online_now ELSE false END AS is_online,
    CASE WHEN cb.show_online THEN cb.last_active_at ELSE NULL END AS last_active_at,
    (
      (CASE WHEN cb.boosted AND p_mode = 'discover' THEN 35.0 ELSE 0.0 END)
      + (CASE WHEN cb.has_super_liked_me THEN 20.0 ELSE 0.0 END)
      + (CASE WHEN cb.relationship_intention = v_me.relationship_intention THEN 15.0 ELSE 0.0 END)
      + (LEAST(5, COALESCE(cardinality(ARRAY(SELECT unnest(cb.cand_interests) INTERSECT SELECT unnest(v_my_interests))), 0)) * 8.0)
      + (CASE WHEN char_length(cb.bio) >= 40 THEN 10.0 ELSE 0.0 END)
      + (CASE WHEN cb.is_verified THEN 8.0 ELSE 0.0 END)
      + (CASE WHEN cb.last_active_at > timezone('utc', now()) - INTERVAL '24 hours' THEN 10.0 ELSE 0.0 END)
    ) AS compatibility_score,
    ARRAY(SELECT unnest(cb.cand_interests) INTERSECT SELECT unnest(v_my_interests)) AS shared_interests,
    cb.cand_interests AS interests,
    cb.hobbies,
    cb.prompts,
    cb.cand_photos AS photos,
    cb.has_liked_me AS liked_me,
    cb.has_super_liked_me AS super_liked_me
  FROM candidate_base cb
  WHERE
    (NOT cb.incognito OR cb.has_liked_me)
    AND (cb.raw_dist_km IS NULL OR cb.raw_dist_km <= COALESCE(v_prefs.max_distance_km, 50))
  ORDER BY
    CASE WHEN p_mode = 'top_picks' THEN 0 ELSE (CASE WHEN cb.boosted THEN 0 ELSE 1 END) END,
    compatibility_score DESC,
    cb.last_active_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 50);
END;
$$;
-- ============================================================================
-- Aalo Dating Platform - 0006 Grants, RLS Recursion Fix & Message Timestamp Trigger
-- ============================================================================

-- 1. Grant schema, table, sequence, and function privileges to anon & authenticated
-- (RLS remains strictly enabled on every table to enforce row-level authorization)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.platform_settings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- 2. Fix infinite recursion in conversation_participants SELECT policy
CREATE OR REPLACE FUNCTION public.is_conversation_member(p_conversation_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE conversation_id = p_conversation_id AND user_id = p_uid
  );
$$;

DROP POLICY IF EXISTS "Participants read conversation_participants" ON public.conversation_participants;
CREATE POLICY "Participants read conversation_participants"
  ON public.conversation_participants FOR SELECT
  USING (public.is_conversation_member(conversation_id));

-- 3. Update conversations.last_message_at automatically on message insert
CREATE OR REPLACE FUNCTION public.bump_conversation_last_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.conversations
  SET last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_conversation_last_message ON public.messages;
CREATE TRIGGER trg_bump_conversation_last_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.bump_conversation_last_message();
