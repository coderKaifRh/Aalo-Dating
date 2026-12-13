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
