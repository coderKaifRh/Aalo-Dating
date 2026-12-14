-- ============================================================================
-- Aalo Dating Platform - 0016 Database Performance Optimization
-- ============================================================================

-- 1. High-impact indexes for discovery, messaging, moderation, and notifications
CREATE INDEX IF NOT EXISTS idx_profiles_active_gender_dob
  ON public.profiles (gender, date_of_birth, last_active_at DESC)
  WHERE account_status = 'active';

CREATE INDEX IF NOT EXISTS idx_user_photos_approved
  ON public.user_photos (user_id, position)
  WHERE moderation_status = 'approved';

CREATE INDEX IF NOT EXISTS idx_user_interests_interest_user
  ON public.user_interests (interest_id, user_id);

CREATE INDEX IF NOT EXISTS idx_conversation_participants_user
  ON public.conversation_participants (user_id, conversation_id);

CREATE INDEX IF NOT EXISTS idx_message_attachments_message
  ON public.message_attachments (message_id);

CREATE INDEX IF NOT EXISTS idx_message_reads_user_msg
  ON public.message_reads (user_id, message_id);

CREATE INDEX IF NOT EXISTS idx_messages_active_conv
  ON public.messages (conversation_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_swipes_rewind_lookup
  ON public.swipes (swiper_id, created_at DESC)
  WHERE NOT is_rewound;

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports (status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_verification_requests_status_created
  ON public.verification_requests (status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

-- 2. Optimized get_discovery_profiles:
--    - SARGable date_of_birth range filter (uses idx_profiles_active_gender_dob)
--    - Inline block check instead of per-row SECURITY DEFINER call
--    - Aggregates photos & interests ONLY for the final LIMITed rows
CREATE OR REPLACE FUNCTION public.get_discovery_profiles(
  p_limit integer DEFAULT 20,
  p_mode text DEFAULT 'discover',
  p_include_explored boolean DEFAULT false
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
  super_liked_me boolean,
  is_new_profile boolean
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
  v_min_age integer;
  v_max_age integer;
  v_min_dob date;
  v_max_dob date;
  v_max_dist integer;
  v_my_interests text[];
  v_eff_limit integer := LEAST(GREATEST(p_limit, 1), 50);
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
  v_min_age := COALESCE(v_prefs.min_age, 18);
  v_max_age := COALESCE(v_prefs.max_age, 99);
  -- SARGable DOB bounds matching date_part('year', age(date_of_birth)) BETWEEN v_min_age AND v_max_age
  v_min_dob := (CURRENT_DATE - ((v_max_age + 1) * INTERVAL '1 year') + INTERVAL '1 day')::date;
  v_max_dob := (CURRENT_DATE - (v_min_age * INTERVAL '1 year'))::date;
  v_max_dist := COALESCE(v_prefs.max_distance_km, 50);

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
      p.created_at AS profile_created_at,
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
      NOT EXISTS (
        SELECT 1 FROM public.swipes s_seen
        WHERE s_seen.swiper_id = v_uid AND s_seen.swiped_id = p.id AND NOT s_seen.is_rewound
      ) AS unseen_profile,
      (
        SELECT count(*)::integer
        FROM public.user_interests ui
        JOIN public.interests i ON i.id = ui.interest_id
        WHERE ui.user_id = p.id AND i.label = ANY(v_my_interests)
      ) AS shared_interest_count
    FROM public.profiles p
    LEFT JOIN public.user_preferences cp ON cp.user_id = p.id
    LEFT JOIN public.user_privacy_settings ups ON ups.user_id = p.id
    LEFT JOIN public.discovery_locations dl ON dl.user_id = p.id
    WHERE p.id <> v_uid
      AND p.account_status = 'active'
      AND p.gender = ANY(COALESCE(v_prefs.interested_in, v_me.interested_in))
      AND v_me.gender = ANY(COALESCE(cp.interested_in, p.interested_in))
      AND p.date_of_birth BETWEEN v_min_dob AND v_max_dob
      AND v_my_age BETWEEN COALESCE(cp.min_age, 18) AND COALESCE(cp.max_age, 99)
      AND NOT EXISTS (
        SELECT 1 FROM public.blocks blk
        WHERE (blk.blocker_id = v_uid AND blk.blocked_id = p.id)
           OR (blk.blocker_id = p.id AND blk.blocked_id = v_uid)
      )
      AND (
        p_include_explored
        OR NOT EXISTS (
          SELECT 1 FROM public.swipes s
          WHERE s.swiper_id = v_uid AND s.swiped_id = p.id AND NOT s.is_rewound
        )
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
  ),
  top_candidates AS (
    SELECT
      cb.*,
      (
        (CASE WHEN cb.boosted AND p_mode = 'discover' THEN 35.0 ELSE 0.0 END)
        + (CASE WHEN cb.has_super_liked_me THEN 20.0 ELSE 0.0 END)
        + (CASE WHEN cb.relationship_intention = v_me.relationship_intention THEN 15.0 ELSE 0.0 END)
        + (LEAST(5, COALESCE(cb.shared_interest_count, 0)) * 8.0)
        + (CASE WHEN char_length(cb.bio) >= 40 THEN 10.0 ELSE 0.0 END)
        + (CASE WHEN cb.is_verified THEN 8.0 ELSE 0.0 END)
        + (CASE WHEN cb.last_active_at > timezone('utc', now()) - INTERVAL '24 hours' THEN 10.0 ELSE 0.0 END)
      )::double precision AS comp_score
    FROM candidate_base cb
    WHERE
      (NOT cb.incognito OR cb.has_liked_me)
      AND (cb.raw_dist_km IS NULL OR cb.raw_dist_km <= v_max_dist)
    ORDER BY
      cb.unseen_profile DESC,
      CASE WHEN p_mode = 'top_picks' THEN 0 ELSE (CASE WHEN cb.boosted THEN 0 ELSE 1 END) END,
      comp_score DESC,
      cb.profile_created_at DESC,
      cb.last_active_at DESC
    LIMIT v_eff_limit
  )
  SELECT
    tc.id,
    tc.display_name,
    CASE WHEN tc.hide_age THEN NULL ELSE tc.calc_age END AS age,
    tc.gender,
    tc.bio,
    tc.occupation,
    tc.education,
    tc.languages,
    tc.relationship_intention,
    tc.height_cm,
    tc.eff_city AS city,
    tc.eff_country AS country_code,
    CASE WHEN tc.hide_distance THEN NULL ELSE ROUND(tc.raw_dist_km)::integer END AS distance_km,
    tc.is_verified,
    tc.verification_level,
    tc.boosted AS is_boosted,
    CASE WHEN tc.show_online THEN tc.online_now ELSE false END AS is_online,
    CASE WHEN tc.show_online THEN tc.last_active_at ELSE NULL END AS last_active_at,
    tc.comp_score AS compatibility_score,
    COALESCE(
      (SELECT array_agg(i.label) FROM public.user_interests ui JOIN public.interests i ON i.id = ui.interest_id
       WHERE ui.user_id = tc.id AND i.label = ANY(v_my_interests)),
      ARRAY[]::text[]
    ) AS shared_interests,
    COALESCE(
      (SELECT array_agg(i.label) FROM public.user_interests ui JOIN public.interests i ON i.id = ui.interest_id
       WHERE ui.user_id = tc.id),
      ARRAY[]::text[]
    ) AS interests,
    tc.hobbies,
    tc.prompts,
    COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'position', ph.position, 'is_primary', ph.is_primary) ORDER BY ph.position)
       FROM public.user_photos ph WHERE ph.user_id = tc.id AND ph.moderation_status = 'approved'),
      '[]'::jsonb
    ) AS photos,
    tc.has_liked_me AS liked_me,
    tc.has_super_liked_me AS super_liked_me,
    tc.unseen_profile AS is_new_profile
  FROM top_candidates tc
  ORDER BY
    tc.unseen_profile DESC,
    CASE WHEN p_mode = 'top_picks' THEN 0 ELSE (CASE WHEN tc.boosted THEN 0 ELSE 1 END) END,
    tc.comp_score DESC,
    tc.profile_created_at DESC,
    tc.last_active_at DESC;
END;
$$;

-- 3. RLS InitPlan optimization: wrap auth.uid() in (SELECT auth.uid()) on hot tables
DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_preferences;
CREATE POLICY "Users manage own preferences" ON public.user_preferences FOR ALL
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users manage own privacy settings" ON public.user_privacy_settings;
CREATE POLICY "Users manage own privacy settings" ON public.user_privacy_settings FOR ALL
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users manage own discovery location" ON public.discovery_locations;
CREATE POLICY "Users manage own discovery location" ON public.discovery_locations FOR ALL
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users read own swipes" ON public.swipes;
CREATE POLICY "Users read own swipes" ON public.swipes FOR SELECT
  USING ((SELECT auth.uid()) = swiper_id);

DROP POLICY IF EXISTS "Participants read their matches" ON public.matches;
CREATE POLICY "Participants read their matches" ON public.matches FOR SELECT
  USING (((SELECT auth.uid()) = user_a_id OR (SELECT auth.uid()) = user_b_id) AND NOT public.is_blocked(user_a_id, user_b_id));

DROP POLICY IF EXISTS "Participants read conversations" ON public.conversations;
CREATE POLICY "Participants read conversations" ON public.conversations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_participants cp
      WHERE cp.conversation_id = id AND cp.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Participants update own read cursor" ON public.conversation_participants;
CREATE POLICY "Participants update own read cursor" ON public.conversation_participants FOR UPDATE
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications" ON public.notifications FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own notifications" ON public.notifications;
CREATE POLICY "Users update own notifications" ON public.notifications FOR UPDATE
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users read own blocks" ON public.blocks;
CREATE POLICY "Users read own blocks" ON public.blocks FOR SELECT
  USING ((SELECT auth.uid()) = blocker_id);

-- 4. Optional maintenance helper to prune read notifications older than 90 days
CREATE OR REPLACE FUNCTION public.cleanup_old_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  DELETE FROM public.notifications
  WHERE is_read = true
    AND created_at < timezone('utc', now()) - INTERVAL '90 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
