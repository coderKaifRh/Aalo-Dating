-- ============================================================================
-- Aalo Dating Platform - 0009 Fix Profile Photo Access via SECURITY DEFINER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_profile_photo_visible(p_owner_id text, p_viewer_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id::text = p_owner_id
      AND p.account_status = 'active'
      AND NOT public.is_blocked(p_viewer_id, p.id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_profile_photo_visible(text, uuid) TO authenticated;

DROP POLICY IF EXISTS "Users read active profile photos" ON storage.objects;
CREATE POLICY "Users read active profile photos"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
      OR public.is_profile_photo_visible((storage.foldername(name))[1])
    )
  );
