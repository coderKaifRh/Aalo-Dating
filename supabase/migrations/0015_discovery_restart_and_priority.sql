-- ============================================================================
-- Aalo Dating Platform - 0015 Discovery Restart & New Profile Priority
-- ============================================================================

-- 1. Update get_discovery_profiles to support p_include_explored ("Start Again")
--    and prioritize newly added / unseen profiles first, then previously explored ones.
DROP FUNCTION IF EXISTS public.get_discovery_profiles(integer, text);
DROP FUNCTION IF EXISTS public.get_discovery_profiles(integer, text, boolean);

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
    )::double precision AS compatibility_score,
    ARRAY(SELECT unnest(cb.cand_interests) INTERSECT SELECT unnest(v_my_interests)) AS shared_interests,
    cb.cand_interests AS interests,
    cb.hobbies,
    cb.prompts,
    cb.cand_photos AS photos,
    cb.has_liked_me AS liked_me,
    cb.has_super_liked_me AS super_liked_me,
    cb.unseen_profile AS is_new_profile
  FROM candidate_base cb
  WHERE
    (NOT cb.incognito OR cb.has_liked_me)
    AND (cb.raw_dist_km IS NULL OR cb.raw_dist_km <= COALESCE(v_prefs.max_distance_km, 50))
  ORDER BY
    cb.unseen_profile DESC,
    CASE WHEN p_mode = 'top_picks' THEN 0 ELSE (CASE WHEN cb.boosted THEN 0 ELSE 1 END) END,
    compatibility_score DESC,
    cb.profile_created_at DESC,
    cb.last_active_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 50);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_discovery_profiles(integer, text, boolean) TO authenticated;

-- 2. Allow updating an existing swipe when re-exploring after "Start Again"
CREATE OR REPLACE FUNCTION public.perform_swipe(
  p_swiped_id uuid,
  p_direction text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_swiper_id uuid := auth.uid();
  v_user_a uuid;
  v_user_b uuid;
  v_lock_key bigint;
  v_existing_swipe RECORD;
  v_swipe_id uuid;
  v_reverse_exists boolean;
  v_match_id uuid;
  v_conversation_id uuid;
  v_swiper_name text;
  v_swiped_name text;
  v_notify_likes boolean;
  v_notify_matches boolean;
BEGIN
  IF v_swiper_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_email_verified(v_swiper_id) THEN
    RAISE EXCEPTION 'Email verification is required before swiping';
  END IF;

  IF p_direction NOT IN ('like', 'pass', 'super_like') THEN
    RAISE EXCEPTION 'Invalid swipe direction';
  END IF;

  IF v_swiper_id = p_swiped_id THEN
    RAISE EXCEPTION 'Cannot swipe on yourself';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_swiper_id AND account_status = 'active') THEN
    RAISE EXCEPTION 'Your account is not active';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_swiped_id AND account_status = 'active') THEN
    RAISE EXCEPTION 'Target profile is unavailable';
  END IF;

  IF public.is_blocked(v_swiper_id, p_swiped_id) THEN
    RAISE EXCEPTION 'Cannot interact with blocked user';
  END IF;

  IF v_swiper_id < p_swiped_id THEN
    v_user_a := v_swiper_id;
    v_user_b := p_swiped_id;
  ELSE
    v_user_a := p_swiped_id;
    v_user_b := v_swiper_id;
  END IF;

  v_lock_key := hashtext(v_user_a::text || ':' || v_user_b::text);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  SELECT * INTO v_existing_swipe
  FROM public.swipes
  WHERE swiper_id = v_swiper_id AND swiped_id = p_swiped_id AND NOT is_rewound
  FOR UPDATE;

  IF FOUND THEN
    v_swipe_id := v_existing_swipe.id;
    IF v_existing_swipe.direction = p_direction AND p_direction = 'pass' THEN
      -- Re-passing in "Start Again" mode: refresh timestamp
      UPDATE public.swipes SET created_at = timezone('utc', now()) WHERE id = v_swipe_id;
      RETURN jsonb_build_object('status', 'recorded', 'swipe_id', v_swipe_id, 'matched', false);
    ELSIF v_existing_swipe.direction = p_direction THEN
      RETURN jsonb_build_object('status', 'duplicate', 'matched', false);
    ELSE
      UPDATE public.swipes
      SET direction = p_direction, created_at = timezone('utc', now())
      WHERE id = v_swipe_id;
      IF p_direction <> 'super_like' THEN
        DELETE FROM public.super_likes WHERE swipe_id = v_swipe_id;
      END IF;
    END IF;
  ELSE
    INSERT INTO public.swipes (swiper_id, swiped_id, direction)
    VALUES (v_swiper_id, p_swiped_id, p_direction)
    RETURNING id INTO v_swipe_id;
  END IF;

  IF p_direction = 'super_like' THEN
    INSERT INTO public.super_likes (sender_id, recipient_id, swipe_id)
    VALUES (v_swiper_id, p_swiped_id, v_swipe_id)
    ON CONFLICT (sender_id, recipient_id) DO NOTHING;
  END IF;

  IF p_direction = 'pass' THEN
    RETURN jsonb_build_object('status', 'recorded', 'swipe_id', v_swipe_id, 'matched', false);
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.swipes
    WHERE swiper_id = p_swiped_id
      AND swiped_id = v_swiper_id
      AND direction IN ('like', 'super_like')
      AND NOT is_rewound
  ) INTO v_reverse_exists;

  SELECT display_name INTO v_swiper_name FROM public.profiles WHERE id = v_swiper_id;
  SELECT display_name INTO v_swiped_name FROM public.profiles WHERE id = p_swiped_id;

  IF v_reverse_exists THEN
    INSERT INTO public.matches (user_a_id, user_b_id, status)
    VALUES (v_user_a, v_user_b, 'active')
    ON CONFLICT (user_a_id, user_b_id) DO UPDATE SET status = 'active', unmatched_by = NULL, unmatched_at = NULL
    RETURNING id INTO v_match_id;

    INSERT INTO public.conversations (match_id)
    VALUES (v_match_id)
    ON CONFLICT (match_id) DO UPDATE SET match_id = EXCLUDED.match_id
    RETURNING id INTO v_conversation_id;

    INSERT INTO public.conversation_participants (conversation_id, user_id)
    VALUES (v_conversation_id, v_user_a), (v_conversation_id, v_user_b)
    ON CONFLICT DO NOTHING;

    SELECT COALESCE(notify_matches, true) INTO v_notify_matches FROM public.user_privacy_settings WHERE user_id = p_swiped_id;
    IF v_notify_matches THEN
      INSERT INTO public.notifications (user_id, type, actor_id, reference_id, title, body)
      VALUES (p_swiped_id, 'match', v_swiper_id, v_match_id, 'New Match!', 'You and ' || v_swiper_name || ' liked each other.');
    END IF;

    SELECT COALESCE(notify_matches, true) INTO v_notify_matches FROM public.user_privacy_settings WHERE user_id = v_swiper_id;
    IF v_notify_matches THEN
      INSERT INTO public.notifications (user_id, type, actor_id, reference_id, title, body)
      VALUES (v_swiper_id, 'match', p_swiped_id, v_match_id, 'New Match!', 'You and ' || v_swiped_name || ' liked each other.');
    END IF;

    RETURN jsonb_build_object(
      'status', 'matched',
      'swipe_id', v_swipe_id,
      'matched', true,
      'match_id', v_match_id,
      'conversation_id', v_conversation_id
    );
  ELSE
    SELECT COALESCE(notify_likes, true) INTO v_notify_likes FROM public.user_privacy_settings WHERE user_id = p_swiped_id;
    IF v_notify_likes THEN
      INSERT INTO public.notifications (user_id, type, actor_id, reference_id, title, body)
      VALUES (
        p_swiped_id,
        CASE WHEN p_direction = 'super_like' THEN 'super_like' ELSE 'like' END,
        v_swiper_id,
        v_swipe_id,
        CASE WHEN p_direction = 'super_like' THEN 'You received a Super Like!' ELSE 'Someone liked you!' END,
        CASE WHEN p_direction = 'super_like' THEN v_swiper_name || ' Super Liked your profile.' ELSE 'See who liked you in your Likes tab.' END
      );
    END IF;

    RETURN jsonb_build_object('status', 'recorded', 'swipe_id', v_swipe_id, 'matched', false);
  END IF;
END;
$$;
