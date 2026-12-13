-- ============================================================================
-- Aalo Dating Platform - 0011 Self-Service Account Deletion RPC
-- Provides a secure database fallback when the delete-account Edge Function
-- is not deployed or unreachable.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_my_account(
  p_reason text DEFAULT 'User requested deletion'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := left(COALESCE(NULLIF(trim(p_reason), ''), 'User requested deletion'), 500);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Record deletion request for auditability before cascade
  INSERT INTO public.account_deletion_requests (user_id, reason, status, completed_at)
  VALUES (v_uid, v_reason, 'processing', timezone('utc', now()));

  -- Preserve an anonymized audit trail (only reference profile if it exists)
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    CASE WHEN EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN v_uid ELSE NULL END,
    'account_deleted',
    'user',
    v_uid::text,
    jsonb_build_object('reason', v_reason, 'method', 'rpc')
  );

  -- Clear optional references that lack ON DELETE SET NULL
  UPDATE public.matches SET unmatched_by = NULL WHERE unmatched_by = v_uid;

  -- Delete auth user (cascades to public.profiles and all relational user data)
  DELETE FROM auth.users WHERE id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  RETURN jsonb_build_object('deleted', true);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;

-- Allow authenticated users to delete their own verification selfies during storage cleanup
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users delete own verification selfie'
  ) THEN
    CREATE POLICY "Users delete own verification selfie"
      ON storage.objects FOR DELETE TO authenticated
      USING (
        bucket_id = 'verification-selfies'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
      );
  END IF;
END $$;
