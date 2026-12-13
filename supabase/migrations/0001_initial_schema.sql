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
