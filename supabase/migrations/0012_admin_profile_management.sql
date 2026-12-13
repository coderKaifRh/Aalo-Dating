-- ============================================================================
-- Aalo Dating Platform - 0012 Admin Full Profile Review & Permanent Deletion
-- ============================================================================

-- 1. List all user profiles with email, photos, and interests (Admin only)
CREATE OR REPLACE FUNCTION public.admin_list_all_profiles()
RETURNS TABLE (
  id uuid,
  email text,
  display_name text,
  date_of_birth date,
  age integer,
  gender text,
  interested_in text[],
  bio text,
  occupation text,
  education text,
  languages text[],
  hobbies text[],
  prompts jsonb,
  relationship_intention text,
  height_cm integer,
  country_code text,
  city text,
  is_verified boolean,
  verification_level text,
  account_status text,
  last_active_at timestamptz,
  created_at timestamptz,
  is_admin boolean,
  interests text[],
  photos jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    u.email::text,
    p.display_name,
    p.date_of_birth,
    date_part('year', age(p.date_of_birth))::integer AS age,
    p.gender,
    p.interested_in,
    p.bio,
    p.occupation,
    p.education,
    p.languages,
    COALESCE(p.hobbies, ARRAY[]::text[]) AS hobbies,
    COALESCE(p.prompts, '[]'::jsonb) AS prompts,
    p.relationship_intention,
    p.height_cm,
    p.country_code,
    p.city,
    p.is_verified,
    p.verification_level,
    p.account_status,
    p.last_active_at,
    p.created_at,
    EXISTS(SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = p.id) AS is_admin,
    COALESCE(
      (
        SELECT array_agg(i.label ORDER BY i.label)
        FROM public.user_interests ui
        JOIN public.interests i ON i.id = ui.interest_id
        WHERE ui.user_id = p.id
      ),
      ARRAY[]::text[]
    ) AS interests,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', up.id,
            'storage_path', up.storage_path,
            'position', up.position,
            'is_primary', up.is_primary,
            'moderation_status', up.moderation_status
          )
          ORDER BY up.is_primary DESC, up.position ASC, up.created_at ASC
        )
        FROM public.user_photos up
        WHERE up.user_id = p.id
      ),
      '[]'::jsonb
    ) AS photos
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  ORDER BY p.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_all_profiles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_all_profiles() TO authenticated;

-- 2. Delete a single unwanted photo (Admin only)
CREATE OR REPLACE FUNCTION public.admin_delete_photo(
  p_photo_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_photo RECORD;
BEGIN
  IF NOT public.is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  DELETE FROM public.user_photos
  WHERE id = p_photo_id
  RETURNING id, user_id, storage_path INTO v_photo;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Photo not found';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    v_admin_id,
    'admin_delete_photo',
    'user_photo',
    v_photo.id::text,
    jsonb_build_object('user_id', v_photo.user_id, 'storage_path', v_photo.storage_path)
  );

  RETURN jsonb_build_object(
    'deleted', true,
    'storage_path', v_photo.storage_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_photo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_photo(uuid) TO authenticated;

-- 3. Permanently delete a user profile and auth account (Admin only)
CREATE OR REPLACE FUNCTION public.admin_delete_user(
  p_target_user_id uuid,
  p_reason text DEFAULT 'Admin removed inconsistent profile'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_reason text := left(COALESCE(NULLIF(trim(p_reason), ''), 'Admin removed inconsistent profile'), 500);
BEGIN
  IF NOT public.is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required';
  END IF;

  IF p_target_user_id = v_admin_id THEN
    RAISE EXCEPTION 'Admins cannot delete their own account from the admin panel';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    v_admin_id,
    'admin_delete_user',
    'user',
    p_target_user_id::text,
    jsonb_build_object('reason', v_reason)
  );

  UPDATE public.matches SET unmatched_by = NULL WHERE unmatched_by = p_target_user_id;

  DELETE FROM auth.users WHERE id = p_target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  RETURN jsonb_build_object('deleted', true, 'user_id', p_target_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid, text) TO authenticated;
