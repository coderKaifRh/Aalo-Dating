-- ============================================================================
-- Aalo Dating Platform - 0008 Fix Profile Photo Access & Enable Realtime
-- ============================================================================

-- 1. Allow authenticated users to read profile-photos of active, non-blocked users
DROP POLICY IF EXISTS "Users read own profile photos" ON storage.objects;
CREATE POLICY "Users read active profile photos"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id::text = (storage.foldername(name))[1]
          AND p.account_status = 'active'
          AND NOT public.is_blocked(auth.uid(), p.id)
      )
    )
  );

-- 2. Enable Supabase Realtime on messaging, notifications, and call signaling tables
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_reads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reads;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'call_signals'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_signals;
  END IF;
END $$;

-- 3. Backfill conversations & participants for any existing active matches (e.g., Kaif & Noshin)
INSERT INTO public.conversations (match_id)
SELECT m.id FROM public.matches m
WHERE m.status = 'active'
  AND NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.match_id = m.id)
ON CONFLICT (match_id) DO NOTHING;

INSERT INTO public.conversation_participants (conversation_id, user_id)
SELECT c.id, m.user_a_id
FROM public.conversations c
JOIN public.matches m ON m.id = c.match_id
WHERE m.status = 'active'
ON CONFLICT DO NOTHING;

INSERT INTO public.conversation_participants (conversation_id, user_id)
SELECT c.id, m.user_b_id
FROM public.conversations c
JOIN public.matches m ON m.id = c.match_id
WHERE m.status = 'active'
ON CONFLICT DO NOTHING;
