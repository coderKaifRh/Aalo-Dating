-- ============================================================================
-- Aalo Dating Platform - 0001 Initial Normalized Schema
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Platform Settings (Configurable Country & Currency System)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

INSERT INTO public.platform_settings (key, value) VALUES
  ('launch_region', '{"default_country": "BD", "default_currency": "BDT", "default_timezone": "Asia/Dhaka", "supported_countries": ["BD", "IN", "GB", "US", "CA", "SG", "AE"]}'),
  ('feature_flags', '{"all_premium_free": true, "video_calling": true, "passport_mode": true, "incognito_mode": true}')
ON CONFLICT (key) DO NOTHING;

-- 2. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 2 AND 40),
  date_of_birth date NOT NULL,
  gender text NOT NULL CHECK (gender IN ('woman', 'man', 'non_binary', 'other')),
  interested_in text[] NOT NULL CHECK (cardinality(interested_in) >= 1),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  occupation text CHECK (occupation IS NULL OR char_length(occupation) <= 80),
  education text CHECK (education IS NULL OR char_length(education) <= 80),
  languages text[] NOT NULL DEFAULT ARRAY['Bengali', 'English'],
  relationship_intention text NOT NULL DEFAULT 'long_term'
    CHECK (relationship_intention IN ('long_term', 'short_term', 'new_friends', 'figuring_out', 'marriage')),
  height_cm integer CHECK (height_cm IS NULL OR (height_cm BETWEEN 120 AND 240)),
  country_code text NOT NULL DEFAULT 'BD' CHECK (char_length(country_code) BETWEEN 2 AND 3),
  city text NOT NULL DEFAULT 'Dhaka' CHECK (char_length(trim(city)) BETWEEN 2 AND 80),
  timezone text NOT NULL DEFAULT 'Asia/Dhaka',
  lat_fuzzy double precision,
  lng_fuzzy double precision,
  is_verified boolean NOT NULL DEFAULT false,
  verification_level text NOT NULL DEFAULT 'none'
    CHECK (verification_level IN ('none', 'email', 'phone', 'selfie')),
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'banned', 'restricted_underage', 'deleted')),
  last_active_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT profiles_adult_dob_check CHECK (date_of_birth <= (CURRENT_DATE - INTERVAL '18 years'))
);

CREATE INDEX idx_profiles_discovery ON public.profiles (account_status, gender, country_code, last_active_at DESC);
CREATE INDEX idx_profiles_coords ON public.profiles (lat_fuzzy, lng_fuzzy) WHERE account_status = 'active';

-- 3. User Preferences
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  min_age integer NOT NULL DEFAULT 18 CHECK (min_age >= 18 AND min_age <= 99),
  max_age integer NOT NULL DEFAULT 45 CHECK (max_age >= 18 AND max_age <= 99 AND max_age >= min_age),
  max_distance_km integer NOT NULL DEFAULT 50 CHECK (max_distance_km BETWEEN 5 AND 500),
  interested_in text[] NOT NULL DEFAULT ARRAY['woman', 'man'],
  preferred_intentions text[] NOT NULL DEFAULT ARRAY[]::text[],
  preferred_languages text[] NOT NULL DEFAULT ARRAY[]::text[],
  preferred_education text[] NOT NULL DEFAULT ARRAY[]::text[],
  only_recently_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 4. User Privacy Settings
CREATE TABLE IF NOT EXISTS public.user_privacy_settings (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  incognito_mode boolean NOT NULL DEFAULT false,
  hide_age boolean NOT NULL DEFAULT false,
  hide_distance boolean NOT NULL DEFAULT false,
  show_online_status boolean NOT NULL DEFAULT true,
  read_receipts_enabled boolean NOT NULL DEFAULT true,
  notify_likes boolean NOT NULL DEFAULT true,
  notify_matches boolean NOT NULL DEFAULT true,
  notify_messages boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 5. Discovery Locations (Passport)
CREATE TABLE IF NOT EXISTS public.discovery_locations (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'actual' CHECK (mode IN ('actual', 'passport')),
  city text NOT NULL DEFAULT 'Dhaka',
  country_code text NOT NULL DEFAULT 'BD',
  lat_fuzzy double precision NOT NULL DEFAULT 23.81,
  lng_fuzzy double precision NOT NULL DEFAULT 90.41,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 6. User Photos
CREATE TABLE IF NOT EXISTS public.user_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  variants jsonb NOT NULL DEFAULT '{}'::jsonb,
  position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 5),
  is_primary boolean NOT NULL DEFAULT false,
  moderation_status text NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_user_photos_user ON public.user_photos (user_id, position);

-- 7. Interests & User Interests
CREATE TABLE IF NOT EXISTS public.interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  label text NOT NULL,
  category text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.user_interests (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  interest_id uuid NOT NULL REFERENCES public.interests(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (user_id, interest_id)
);

-- 8. Swipes
CREATE TABLE IF NOT EXISTS public.swipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  swiper_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  swiped_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('like', 'pass', 'super_like')),
  is_rewound boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CHECK (swiper_id <> swiped_id)
);

CREATE UNIQUE INDEX idx_swipes_unique_active ON public.swipes (swiper_id, swiped_id) WHERE NOT is_rewound;
CREATE INDEX idx_swipes_swiped_active ON public.swipes (swiped_id, direction, created_at DESC) WHERE NOT is_rewound;

-- 9. Super Likes
CREATE TABLE IF NOT EXISTS public.super_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  swipe_id uuid NOT NULL REFERENCES public.swipes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (sender_id, recipient_id)
);

-- 10. Boosts
CREATE TABLE IF NOT EXISTS public.boosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  activated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired'))
);

CREATE INDEX idx_boosts_active ON public.boosts (user_id, expires_at DESC) WHERE status = 'active';

-- 11. Matches
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unmatched', 'blocked')),
  matched_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  unmatched_by uuid REFERENCES public.profiles(id),
  unmatched_at timestamptz,
  CHECK (user_a_id < user_b_id),
  UNIQUE (user_a_id, user_b_id)
);

CREATE INDEX idx_matches_user_a ON public.matches (user_a_id, status);
CREATE INDEX idx_matches_user_b ON public.matches (user_b_id, status);

-- 12. Conversations & Participants
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz,
  is_muted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (conversation_id, user_id)
);

-- 13. Messages, Attachments & Read Receipts
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 2000),
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'system')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE INDEX idx_messages_conversation_created ON public.messages (conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  width integer,
  height integer,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.message_reads (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (message_id, user_id)
);

-- 14. WebRTC Call Signaling
CREATE TABLE IF NOT EXISTS public.call_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  caller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  signal_type text NOT NULL CHECK (signal_type IN ('offer', 'answer', 'ice_candidate', 'end', 'reject')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_call_signals_callee ON public.call_signals (callee_id, created_at DESC);

-- 15. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('like', 'super_like', 'match', 'message', 'call', 'verification', 'moderation', 'security')),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reference_id uuid,
  title text NOT NULL,
  body text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- 16. Blocks & Reports
CREATE TABLE IF NOT EXISTS public.blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CHECK (blocker_id <> blocked_id),
  UNIQUE (blocker_id, blocked_id)
);

CREATE INDEX idx_blocks_blocked ON public.blocks (blocked_id, blocker_id);

CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('harassment', 'fake_profile', 'spam_scam', 'inappropriate_content', 'underage_concern', 'offline_safety', 'other')),
  details text NOT NULL CHECK (char_length(trim(details)) BETWEEN 10 AND 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 17. Profile Verifications & Requests
CREATE TABLE IF NOT EXISTS public.profile_verifications (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  email_verified boolean NOT NULL DEFAULT false,
  phone_verified boolean NOT NULL DEFAULT false,
  selfie_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  verification_type text NOT NULL CHECK (verification_type IN ('selfie', 'phone')),
  selfie_storage_path text,
  pose_prompt text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (timezone('utc', now()) + INTERVAL '30 days'),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 18. Devices, Sessions & Account Deletion
CREATE TABLE IF NOT EXISTS public.user_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_label text NOT NULL,
  platform text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_tag text NOT NULL,
  user_agent text,
  last_active_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed')),
  requested_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  completed_at timestamptz
);

-- 19. Admin Roles, Moderation Actions & Audit Logs
CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('moderator', 'admin', 'super_admin')),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action_type text NOT NULL CHECK (action_type IN ('warn', 'suspend', 'ban', 'unban', 'restrict_underage', 'photo_reject', 'appeal_approve', 'appeal_deny')),
  reason text NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- ============================================================================
-- Triggers: updated_at, immutable fields protection, max photos enforcement
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_preferences_updated_at BEFORE UPDATE ON public.user_preferences FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_privacy_updated_at BEFORE UPDATE ON public.user_privacy_settings FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_discovery_loc_updated_at BEFORE UPDATE ON public.discovery_locations FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_reports_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Prevent users from altering date_of_birth, verification status, or account_status directly
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  SELECT EXISTS(SELECT 1 FROM public.admin_roles WHERE user_id = auth.uid()) INTO v_is_admin;

  -- Allow service_role (auth.uid() IS NULL in direct postgres/service role) or admin
  IF auth.uid() IS NOT NULL AND NOT v_is_admin THEN
    IF NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth THEN
      RAISE EXCEPTION 'Date of birth cannot be modified after registration';
    END IF;
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified OR NEW.verification_level IS DISTINCT FROM OLD.verification_level THEN
      RAISE EXCEPTION 'Verification status cannot be modified by user';
    END IF;
    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Account status cannot be modified by user';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileged_fields();

-- Enforce max 6 photos per user
CREATE OR REPLACE FUNCTION public.enforce_max_photos()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.user_photos WHERE user_id = NEW.user_id;
  IF v_count >= 6 THEN
    RAISE EXCEPTION 'Maximum of 6 profile photos allowed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_max_photos
  BEFORE INSERT ON public.user_photos
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_photos();
-- ============================================================================
-- Aalo Dating Platform - 0002 Row Level Security (RLS) Policies
-- ============================================================================

-- Helper functions
CREATE OR REPLACE FUNCTION public.is_admin(p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_roles WHERE user_id = p_uid
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked(p_user_a uuid, p_user_b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocks
    WHERE (blocker_id = p_user_a AND blocked_id = p_user_b)
       OR (blocker_id = p_user_b AND blocked_id = p_user_a)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_email_verified(p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_uid AND email_confirmed_at IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_match_participant(p_conversation_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    JOIN public.conversations c ON c.id = cp.conversation_id
    JOIN public.matches m ON m.id = c.match_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_uid
      AND m.status = 'active'
      AND NOT public.is_blocked(m.user_a_id, m.user_b_id)
  );
$$;

-- Enable RLS on every table
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_privacy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.super_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. platform_settings
CREATE POLICY "Anyone can read platform settings" ON public.platform_settings FOR SELECT USING (true);
CREATE POLICY "Admins manage platform settings" ON public.platform_settings FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 2. profiles
CREATE POLICY "Users read own profile or active matched profile or admin"
  ON public.profiles FOR SELECT
  USING (
    auth.uid() = id
    OR public.is_admin()
    OR (
      account_status = 'active'
      AND NOT public.is_blocked(auth.uid(), id)
      AND EXISTS (
        SELECT 1 FROM public.matches m
        WHERE m.status = 'active'
          AND ((m.user_a_id = auth.uid() AND m.user_b_id = id)
            OR (m.user_b_id = auth.uid() AND m.user_a_id = id))
      )
    )
  );

CREATE POLICY "Users insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

-- 3. user_preferences
CREATE POLICY "Users manage own preferences"
  ON public.user_preferences FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. user_privacy_settings
CREATE POLICY "Users manage own privacy settings"
  ON public.user_privacy_settings FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. discovery_locations
CREATE POLICY "Users manage own discovery location"
  ON public.discovery_locations FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. user_photos
CREATE POLICY "Users read own, matched, or approved photos"
  ON public.user_photos FOR SELECT
  USING (
    auth.uid() = user_id
    OR public.is_admin()
    OR (
      moderation_status = 'approved'
      AND NOT public.is_blocked(auth.uid(), user_id)
      AND EXISTS (
        SELECT 1 FROM public.matches m
        WHERE m.status = 'active'
          AND ((m.user_a_id = auth.uid() AND m.user_b_id = user_id)
            OR (m.user_b_id = auth.uid() AND m.user_a_id = user_id))
      )
    )
  );

CREATE POLICY "Users insert own photos" ON public.user_photos FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own photos" ON public.user_photos FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own photos" ON public.user_photos FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

-- 7. interests & user_interests
CREATE POLICY "Authenticated read interests" ON public.interests FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users manage own interests" ON public.user_interests FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Matched users read interests" ON public.user_interests FOR SELECT USING (
  auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM public.matches m
    WHERE m.status = 'active'
      AND ((m.user_a_id = auth.uid() AND m.user_b_id = user_id)
        OR (m.user_b_id = auth.uid() AND m.user_a_id = user_id))
  )
);

-- 8. swipes (users can only read their own swipes; writes should go via RPC, but direct insert restricted to own swiper_id)
CREATE POLICY "Users read own swipes" ON public.swipes FOR SELECT USING (auth.uid() = swiper_id);
CREATE POLICY "Users insert own swipes" ON public.swipes FOR INSERT WITH CHECK (auth.uid() = swiper_id AND public.is_email_verified());

-- 9. super_likes
CREATE POLICY "Users read sent or received super likes" ON public.super_likes FOR SELECT
  USING (auth.uid() = sender_id OR (auth.uid() = recipient_id AND NOT public.is_blocked(auth.uid(), sender_id)));

-- 10. boosts
CREATE POLICY "Users read own boosts" ON public.boosts FOR SELECT USING (auth.uid() = user_id);

-- 11. matches
CREATE POLICY "Participants read their matches" ON public.matches FOR SELECT
  USING ((auth.uid() = user_a_id OR auth.uid() = user_b_id) AND NOT public.is_blocked(user_a_id, user_b_id));

-- 12. conversations & participants
CREATE POLICY "Participants read conversations" ON public.conversations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_participants cp
      WHERE cp.conversation_id = id AND cp.user_id = auth.uid()
    )
  );

CREATE POLICY "Participants read conversation_participants" ON public.conversation_participants FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_participants cp2
      WHERE cp2.conversation_id = conversation_id AND cp2.user_id = auth.uid()
    )
  );

CREATE POLICY "Participants update own read cursor" ON public.conversation_participants FOR UPDATE
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 13. messages, attachments, reads
CREATE POLICY "Participants read messages" ON public.messages FOR SELECT
  USING (public.is_active_match_participant(conversation_id));

CREATE POLICY "Participants send messages" ON public.messages FOR INSERT
  WITH CHECK (
    auth.uid() = sender_id
    AND public.is_email_verified()
    AND public.is_active_match_participant(conversation_id)
  );

CREATE POLICY "Senders soft-delete own messages" ON public.messages FOR UPDATE
  USING (auth.uid() = sender_id) WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Participants read attachments" ON public.message_attachments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_active_match_participant(m.conversation_id)
    )
  );

CREATE POLICY "Senders insert attachments" ON public.message_attachments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND m.sender_id = auth.uid() AND public.is_active_match_participant(m.conversation_id)
    )
  );

CREATE POLICY "Participants read message_reads" ON public.message_reads FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_active_match_participant(m.conversation_id)
    )
  );

CREATE POLICY "Participants mark messages read" ON public.message_reads FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND m.sender_id <> auth.uid() AND public.is_active_match_participant(m.conversation_id)
    )
  );

-- 14. call_signals
CREATE POLICY "Participants read call signals" ON public.call_signals FOR SELECT
  USING ((auth.uid() = caller_id OR auth.uid() = callee_id) AND public.is_active_match_participant(conversation_id));

CREATE POLICY "Participants send call signals" ON public.call_signals FOR INSERT
  WITH CHECK (auth.uid() = caller_id AND public.is_active_match_participant(conversation_id));

-- 15. notifications
CREATE POLICY "Users read own notifications" ON public.notifications FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users update own notifications" ON public.notifications FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 16. blocks & reports
CREATE POLICY "Users read own blocks" ON public.blocks FOR SELECT USING (auth.uid() = blocker_id);
CREATE POLICY "Users create own blocks" ON public.blocks FOR INSERT WITH CHECK (auth.uid() = blocker_id);
CREATE POLICY "Users delete own blocks" ON public.blocks FOR DELETE USING (auth.uid() = blocker_id);

CREATE POLICY "Users read own reports or admin" ON public.reports FOR SELECT USING (auth.uid() = reporter_id OR public.is_admin());
CREATE POLICY "Users create reports" ON public.reports FOR INSERT WITH CHECK (auth.uid() = reporter_id AND reporter_id <> reported_user_id);
CREATE POLICY "Admins update reports" ON public.reports FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 17. profile_verifications & verification_requests
CREATE POLICY "Users read own verification status or admin" ON public.profile_verifications FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Users read own verification requests or admin" ON public.verification_requests FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Users create own verification requests" ON public.verification_requests FOR INSERT WITH CHECK (auth.uid() = user_id AND status = 'pending');
CREATE POLICY "Admins update verification requests" ON public.verification_requests FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 18. devices, sessions, deletion requests
CREATE POLICY "Users manage own devices" ON public.user_devices FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own sessions" ON public.user_sessions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users read/create own deletion requests" ON public.account_deletion_requests FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Users insert own deletion request" ON public.account_deletion_requests FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 19. admin_roles, moderation_actions, audit_logs
CREATE POLICY "Admins read admin_roles" ON public.admin_roles FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Admins read moderation_actions" ON public.moderation_actions FOR SELECT USING (public.is_admin() OR auth.uid() = target_user_id);
CREATE POLICY "Admins insert moderation_actions" ON public.moderation_actions FOR INSERT WITH CHECK (public.is_admin() AND auth.uid() = admin_id);
CREATE POLICY "Admins read audit_logs" ON public.audit_logs FOR SELECT USING (public.is_admin());
-- ============================================================================
-- Aalo Dating Platform - 0003 Atomic Business Logic RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.haversine_km(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) RETURNS double precision LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL
    ELSE 6371.0 * acos(
      LEAST(1.0, GREATEST(-1.0,
        cos(radians(lat1)) * cos(radians(lat2)) * cos(radians(lng2) - radians(lng1))
        + sin(radians(lat1)) * sin(radians(lat2))
      ))
    )
  END;
$$;

-- 1. Atomic Swipe & Mutual Match Engine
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

  -- Check account statuses & blocks
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_swiper_id AND account_status = 'active') THEN
    RAISE EXCEPTION 'Your account is not active';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_swiped_id AND account_status = 'active') THEN
    RAISE EXCEPTION 'Target profile is unavailable';
  END IF;

  IF public.is_blocked(v_swiper_id, p_swiped_id) THEN
    RAISE EXCEPTION 'Cannot interact with blocked user';
  END IF;

  -- Canonical pair ordering for advisory lock and match uniqueness
  IF v_swiper_id < p_swiped_id THEN
    v_user_a := v_swiper_id;
    v_user_b := p_swiped_id;
  ELSE
    v_user_a := p_swiped_id;
    v_user_b := v_swiper_id;
  END IF;

  v_lock_key := hashtext(v_user_a::text || ':' || v_user_b::text);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Prevent duplicate active swipe
  IF EXISTS (
    SELECT 1 FROM public.swipes
    WHERE swiper_id = v_swiper_id AND swiped_id = p_swiped_id AND NOT is_rewound
  ) THEN
    RETURN jsonb_build_object('status', 'duplicate', 'matched', false);
  END IF;

  INSERT INTO public.swipes (swiper_id, swiped_id, direction)
  VALUES (v_swiper_id, p_swiped_id, p_direction)
  RETURNING id INTO v_swipe_id;

  IF p_direction = 'super_like' THEN
    INSERT INTO public.super_likes (sender_id, recipient_id, swipe_id)
    VALUES (v_swiper_id, p_swiped_id, v_swipe_id)
    ON CONFLICT (sender_id, recipient_id) DO NOTHING;
  END IF;

  IF p_direction = 'pass' THEN
    RETURN jsonb_build_object('status', 'recorded', 'swipe_id', v_swipe_id, 'matched', false);
  END IF;

  -- Check if reverse active like / super_like exists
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
    -- Create match atomically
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

    -- Notify both users if enabled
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
    -- Notify recipient of like / super_like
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

-- 2. Unlimited Rewind (Ownership-Verified)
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

  SELECT * INTO v_swipe
  FROM public.swipes
  WHERE swiper_id = v_uid AND NOT is_rewound
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('rewound', false, 'reason', 'No eligible swipe to rewind');
  END IF;

  -- Check if this swipe created a match with no messages yet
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

-- 3. Discovery & Top Picks Query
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
      -- Mutual gender preference
      AND p.gender = ANY(COALESCE(v_prefs.interested_in, v_me.interested_in))
      AND v_me.gender = ANY(COALESCE(cp.interested_in, p.interested_in))
      -- Age range
      AND date_part('year', age(p.date_of_birth))::integer BETWEEN COALESCE(v_prefs.min_age, 18) AND COALESCE(v_prefs.max_age, 99)
      AND v_my_age BETWEEN COALESCE(cp.min_age, 18) AND COALESCE(cp.max_age, 99)
      -- Exclude blocked either way
      AND NOT public.is_blocked(v_uid, p.id)
      -- Exclude already swiped (non-rewound)
      AND NOT EXISTS (
        SELECT 1 FROM public.swipes s
        WHERE s.swiper_id = v_uid AND s.swiped_id = p.id AND NOT s.is_rewound
      )
      -- Exclude active matches
      AND NOT EXISTS (
        SELECT 1 FROM public.matches m
        WHERE m.status = 'active'
          AND ((m.user_a_id = v_uid AND m.user_b_id = p.id) OR (m.user_b_id = v_uid AND m.user_a_id = p.id))
      )
      -- Optional filters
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
    cb.cand_photos AS photos,
    cb.has_liked_me AS liked_me,
    cb.has_super_liked_me AS super_liked_me
  FROM candidate_base cb
  WHERE
    -- Incognito rule: only visible if they already liked the current user
    (NOT cb.incognito OR cb.has_liked_me)
    -- Distance filter
    AND (cb.raw_dist_km IS NULL OR cb.raw_dist_km <= COALESCE(v_prefs.max_distance_km, 50))
  ORDER BY
    CASE WHEN p_mode = 'top_picks' THEN 0 ELSE (CASE WHEN cb.boosted THEN 0 ELSE 1 END) END,
    compatibility_score DESC,
    cb.last_active_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 50);
END;
$$;

-- 4. See Who Likes You (Authorized Incoming Likes)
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
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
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
  WHERE s.swiped_id = auth.uid()
    AND s.direction IN ('like', 'super_like')
    AND NOT s.is_rewound
    AND p.account_status = 'active'
    AND NOT public.is_blocked(auth.uid(), p.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.swipes s2
      WHERE s2.swiper_id = auth.uid() AND s2.swiped_id = p.id AND NOT s2.is_rewound
    )
  ORDER BY (s.direction = 'super_like') DESC, s.created_at DESC;
$$;

-- 5. Server-Controlled Boost Activation (30 min duration, 1h cooldown)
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

  -- Expire old boosts
  UPDATE public.boosts
  SET status = 'expired'
  WHERE user_id = v_uid AND status = 'active' AND expires_at <= timezone('utc', now());

  -- Check active or recent cooldown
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

-- 6. Block User & Unmatch
CREATE OR REPLACE FUNCTION public.block_user(p_blocked_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR v_uid = p_blocked_id THEN
    RAISE EXCEPTION 'Invalid block request';
  END IF;

  INSERT INTO public.blocks (blocker_id, blocked_id, reason)
  VALUES (v_uid, p_blocked_id, p_reason)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;

  UPDATE public.matches
  SET status = 'blocked', unmatched_by = v_uid, unmatched_at = timezone('utc', now())
  WHERE (user_a_id = v_uid AND user_b_id = p_blocked_id)
     OR (user_b_id = v_uid AND user_a_id = p_blocked_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.unmatch_user(p_match_id uuid)
RETURNS void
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

  UPDATE public.matches
  SET status = 'unmatched', unmatched_by = v_uid, unmatched_at = timezone('utc', now())
  WHERE id = p_match_id
    AND (user_a_id = v_uid OR user_b_id = v_uid)
    AND status = 'active';
END;
$$;

-- 7. Admin Moderation & Verification Review (Strict Role Check + Audit Trail)
CREATE OR REPLACE FUNCTION public.admin_moderate_user(
  p_target_user_id uuid,
  p_action_type text,
  p_reason text,
  p_expires_at timestamptz DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
BEGIN
  IF NOT public.is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  IF p_action_type = 'suspend' THEN
    UPDATE public.profiles SET account_status = 'suspended' WHERE id = p_target_user_id;
  ELSIF p_action_type = 'ban' THEN
    UPDATE public.profiles SET account_status = 'banned' WHERE id = p_target_user_id;
  ELSIF p_action_type = 'restrict_underage' THEN
    UPDATE public.profiles SET account_status = 'restricted_underage' WHERE id = p_target_user_id;
  ELSIF p_action_type IN ('unban', 'appeal_approve') THEN
    UPDATE public.profiles SET account_status = 'active' WHERE id = p_target_user_id;
  END IF;

  INSERT INTO public.moderation_actions (target_user_id, admin_id, action_type, reason, expires_at)
  VALUES (p_target_user_id, v_admin_id, p_action_type, p_reason, p_expires_at);

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (v_admin_id, 'moderation.' || p_action_type, 'profile', p_target_user_id::text, jsonb_build_object('reason', p_reason));

  INSERT INTO public.notifications (user_id, type, title, body)
  VALUES (p_target_user_id, 'moderation', 'Account Moderation Notice', 'Action: ' || p_action_type || ' â€” ' || p_reason);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_verification(
  p_request_id uuid,
  p_decision text,
  p_rejection_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_req RECORD;
BEGIN
  IF NOT public.is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_req FROM public.verification_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification request not found';
  END IF;

  UPDATE public.verification_requests
  SET status = p_decision,
      rejection_reason = p_rejection_reason,
      reviewed_by = v_admin_id,
      reviewed_at = timezone('utc', now())
  WHERE id = p_request_id;

  IF p_decision = 'approved' THEN
    INSERT INTO public.profile_verifications (user_id, selfie_verified, verified_at)
    VALUES (v_req.user_id, true, timezone('utc', now()))
    ON CONFLICT (user_id) DO UPDATE SET selfie_verified = true, verified_at = timezone('utc', now()), updated_at = timezone('utc', now());

    UPDATE public.profiles SET is_verified = true, verification_level = 'selfie' WHERE id = v_req.user_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (v_admin_id, 'verification.' || p_decision, 'verification_request', p_request_id::text, jsonb_build_object('user_id', v_req.user_id));

  INSERT INTO public.notifications (user_id, type, title, body)
  VALUES (
    v_req.user_id,
    'verification',
    CASE WHEN p_decision = 'approved' THEN 'Profile Verified!' ELSE 'Verification Update' END,
    CASE WHEN p_decision = 'approved' THEN 'Your selfie verification was approved.' ELSE COALESCE(p_rejection_reason, 'Your verification request was not approved.') END
  );
END;
$$;
-- ============================================================================
-- Aalo Dating Platform - 0004 Private Storage Buckets & Policies
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('profile-photos', 'profile-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('chat-attachments', 'chat-attachments', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('verification-selfies', 'verification-selfies', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Profile photos: owner can upload/delete in their own folder; authenticated users access via signed URLs
CREATE POLICY "Users upload own profile photos"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users read own profile photos"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'profile-photos' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));

CREATE POLICY "Users delete own profile photos"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'profile-photos' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));

-- Chat attachments: scoped to conversation_id folder and active participants
CREATE POLICY "Participants upload chat attachments"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND public.is_active_match_participant(((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY "Participants read chat attachments"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-attachments'
    AND public.is_active_match_participant(((storage.foldername(name))[1])::uuid)
  );

-- Verification selfies: owner upload only, admin/owner read only
CREATE POLICY "Users upload own verification selfie"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'verification-selfies' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Owner or admin read verification selfie"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'verification-selfies' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));
-- Seed Interests Catalog
INSERT INTO public.interests (slug, label, category) VALUES
  ('travel', 'Travel', 'Lifestyle'),
  ('photography', 'Photography', 'Creative'),
  ('coffee', 'Specialty Coffee', 'Food & Drink'),
  ('street-food', 'Street Food', 'Food & Drink'),
  ('cricket', 'Cricket', 'Sports'),
  ('football', 'Football', 'Sports'),
  ('music', 'Live Music', 'Arts'),
  ('books', 'Reading', 'Culture'),
  ('cooking', 'Cooking', 'Food & Drink'),
  ('technology', 'Technology', 'Interests'),
  ('fitness', 'Fitness & Gym', 'Wellness'),
  ('hiking', 'Hiking & Nature', 'Outdoors'),
  ('cinema', 'Cinema & Films', 'Arts'),
  ('art', 'Art & Museums', 'Creative'),
  ('gaming', 'Gaming', 'Interests'),
  ('volunteering', 'Volunteering', 'Community'),
  ('tea', 'Chai & Tea', 'Food & Drink'),
  ('yoga', 'Yoga & Mindfulness', 'Wellness'),
  ('cycling', 'Cycling', 'Outdoors'),
  ('entrepreneurship', 'Startups', 'Career')
ON CONFLICT (slug) DO NOTHING;
