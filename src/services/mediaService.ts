import { supabase } from '@/lib/supabase/client';

export type MediaBucket = 'profile-photos' | 'chat-attachments' | 'verification-selfies';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;

export async function uploadValidatedImage(
  file: File,
  bucket: MediaBucket,
  conversationId?: string
): Promise<{ storage_path: string; mime_type: string; byte_size: number; signed_url: string | null }> {
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error('Only JPEG, PNG, and WebP images are allowed');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('Image must be 5 MB or smaller');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('bucket', bucket);
  if (conversationId) formData.append('conversationId', conversationId);

  const { data, error } = await supabase.functions.invoke('upload-media', {
    body: formData,
  });

  if (!error && data?.storage_path) {
    return data;
  }

  // Fallback to direct RLS-protected Supabase Storage if Edge Function is not deployed yet
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('Authentication required for upload');

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const prefix = bucket === 'chat-attachments' && conversationId ? conversationId : uid;
  const storagePath = `${prefix}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadErr } = await supabase.storage.from(bucket).upload(storagePath, file, {
    contentType: file.type,
    upsert: false,
  });

  if (uploadErr) {
    throw new Error(uploadErr.message || 'Image upload failed');
  }

  const { data: signed } = await supabase.storage.from(bucket).createSignedUrl(storagePath, 900);
  return {
    storage_path: storagePath,
    mime_type: file.type,
    byte_size: file.size,
    signed_url: signed?.signedUrl ?? null,
  };
}

export async function fetchSignedUrls(
  bucket: MediaBucket,
  paths: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (unique.length === 0) return {};

  const { data, error } = await supabase.functions.invoke('get-signed-urls', {
    body: { bucket, paths: unique },
  });

  if (!error && data?.urls && Object.keys(data.urls).length > 0) {
    return data.urls as Record<string, string>;
  }

  // Fallback to direct RLS-protected signed URLs
  const urls: Record<string, string> = {};
  await Promise.all(
    unique.slice(0, 30).map(async (p) => {
      const { data: signed } = await supabase.storage.from(bucket).createSignedUrl(p, 900);
      if (signed?.signedUrl) urls[p] = signed.signedUrl;
    })
  );
  return urls;
}
