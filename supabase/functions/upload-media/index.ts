import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowedRaw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const allowedList = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = 'null';
  if (allowedList.length > 0) {
    if (allowedList.includes(origin)) allowOrigin = origin;
  } else if (
    /^https?:\/\/localhost(:\d+)?$/.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.(vercel\.app|pages\.dev)$/.test(origin)
  ) {
    allowOrigin = origin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detectImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Strips EXIF/APPn metadata segments from JPEG bytes so GPS and camera metadata are removed.
 */
function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker === 0xda) {
      // Start of Scan: copy rest of image data
      for (let j = i; j < bytes.length; j++) out.push(bytes[j]);
      return new Uint8Array(out);
    }
    if (marker === 0xd9) {
      out.push(0xff, 0xd9);
      return new Uint8Array(out);
    }
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (segLen < 2 || i + 2 + segLen > bytes.length) break;
    // Drop APP1..APP15 (0xE1..0xEF) and COM (0xFE) which contain EXIF/GPS/comments
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      for (let j = i; j < i + 2 + segLen; j++) out.push(bytes[j]);
    }
    i += 2 + segLen;
  }
  return bytes;
}

/**
 * Strips PNG metadata chunks (eXIf, tEXt, iTXt, zTXt) while preserving image data.
 */
function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const METADATA_CHUNKS = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);
  const out: number[] = Array.from(bytes.slice(0, 8));
  let i = 8;
  while (i + 12 <= bytes.length) {
    const len = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const totalLen = 12 + len;
    if (i + totalLen > bytes.length) return bytes;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (!METADATA_CHUNKS.has(type)) {
      for (let j = i; j < i + totalLen; j++) out.push(bytes[j]);
    }
    i += totalLen;
    if (type === 'IEND') break;
  }
  return new Uint8Array(out);
}

/**
 * Strips WebP EXIF and XMP metadata chunks from RIFF container.
 */
function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12) return bytes;
  const chunks: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= bytes.length) {
    const type = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
    const size = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24);
    const paddedSize = size + (size % 2);
    const totalLen = 8 + paddedSize;
    if (i + totalLen > bytes.length) return bytes;
    if (type !== 'EXIF' && type !== 'XMP ') {
      chunks.push(bytes.slice(i, i + totalLen));
    }
    i += totalLen;
  }
  const payloadLen = 4 + chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(8 + payloadLen);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  out[4] = payloadLen & 0xff;
  out[5] = (payloadLen >> 8) & 0xff;
  out[6] = (payloadLen >> 16) & 0xff;
  out[7] = (payloadLen >> 24) & 0xff;
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let offset = 12;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const bucket = (formData.get('bucket') as string | null) ?? 'profile-photos';
    const conversationId = formData.get('conversationId') as string | null;

    if (!file) {
      return new Response(JSON.stringify({ error: 'No file provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!['profile-photos', 'chat-attachments', 'verification-selfies'].includes(bucket)) {
      return new Response(JSON.stringify({ error: 'Invalid bucket' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (file.size > 5 * 1024 * 1024) {
      return new Response(JSON.stringify({ error: 'File exceeds 5MB limit' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const detectedMime = detectImageType(rawBytes);
    if (!detectedMime) {
      return new Response(JSON.stringify({ error: 'Unsupported or invalid image content' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const cleanBytes =
      detectedMime === 'image/jpeg'
        ? stripJpegMetadata(rawBytes)
        : detectedMime === 'image/png'
          ? stripPngMetadata(rawBytes)
          : stripWebpMetadata(rawBytes);
    const ext = detectedMime === 'image/jpeg' ? 'jpg' : detectedMime === 'image/png' ? 'png' : 'webp';
    const fileId = crypto.randomUUID();
    const prefix = bucket === 'chat-attachments' && conversationId ? conversationId : user.id;
    const storagePath = `${prefix}/${fileId}.${ext}`;

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // If chat attachment, verify participant authorization
    if (bucket === 'chat-attachments') {
      if (!conversationId || !UUID_RE.test(conversationId)) {
        return new Response(JSON.stringify({ error: 'Valid conversationId required for chat attachments' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: participant } = await adminClient
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!participant) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const { error: uploadError } = await adminClient.storage
      .from(bucket)
      .upload(storagePath, cleanBytes, {
        contentType: detectedMime,
        upsert: false,
      });

    if (uploadError) {
      return new Response(JSON.stringify({ error: 'Storage upload failed' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: signed } = await adminClient.storage
      .from(bucket)
      .createSignedUrl(storagePath, 900);

    return new Response(
      JSON.stringify({
        storage_path: storagePath,
        mime_type: detectedMime,
        byte_size: cleanBytes.byteLength,
        signed_url: signed?.signedUrl ?? null,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[upload-media] error', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
