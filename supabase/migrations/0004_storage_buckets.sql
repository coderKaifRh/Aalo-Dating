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
