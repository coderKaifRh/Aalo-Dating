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
