-- ============================================================================
-- Aalo Dating Platform - 0010 Fix Ambiguous id in Matched Profiles RLS Policy
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_matched_with(p_other_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.matches m
    WHERE m.status = 'active'
      AND (
        (m.user_a_id = p_uid AND m.user_b_id = p_other_id)
        OR (m.user_b_id = p_uid AND m.user_a_id = p_other_id)
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_matched_with(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "Users read own profile or active matched profile or admin" ON public.profiles;
CREATE POLICY "Users read own profile or active matched profile or admin"
  ON public.profiles FOR SELECT
  USING (
    auth.uid() = id
    OR public.is_admin()
    OR (
      account_status = 'active'
      AND NOT public.is_blocked(auth.uid(), id)
      AND public.is_matched_with(id)
    )
  );
