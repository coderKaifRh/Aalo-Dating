-- ============================================================================
-- Aalo Dating Platform - 0014 Block Suspended/Banned Users From Active Chat
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_match_participant(p_conversation_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    JOIN public.conversations c ON c.id = cp.conversation_id
    JOIN public.matches m ON m.id = c.match_id
    JOIN public.profiles p_a ON p_a.id = m.user_a_id
    JOIN public.profiles p_b ON p_b.id = m.user_b_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_uid
      AND m.status = 'active'
      AND p_a.account_status = 'active'
      AND p_b.account_status = 'active'
      AND NOT public.is_blocked(m.user_a_id, m.user_b_id)
  );
$$;
