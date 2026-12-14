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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function detectMime(path: string, blobType?: string): string {
  if (blobType && ['image/jpeg', 'image/png', 'image/webp'].includes(blobType)) {
    return blobType;
  }
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

interface FaceMatchResult {
  is_same_person: boolean;
  is_live_selfie: boolean;
  matches_pose: boolean;
  confidence: number;
  reason: string;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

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

    const body = await req.json().catch(() => ({}));
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      return new Response(JSON.stringify({ error: 'Valid requestId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: verReq, error: reqErr } = await adminClient
      .from('verification_requests')
      .select('id, user_id, selfie_storage_path, pose_prompt, status')
      .eq('id', requestId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (reqErr || !verReq) {
      return new Response(JSON.stringify({ error: 'Verification request not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (verReq.status !== 'pending') {
      return new Response(JSON.stringify({ status: verReq.status, auto: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ status: 'pending', auto: false, reason: 'Queued for moderator review.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: primaryPhoto } = await adminClient
      .from('user_photos')
      .select('storage_path')
      .eq('user_id', user.id)
      .order('is_primary', { ascending: false })
      .order('position', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!primaryPhoto?.storage_path || !verReq.selfie_storage_path) {
      return new Response(
        JSON.stringify({
          status: 'pending',
          auto: false,
          reason: 'Add at least one profile photo for automatic matching; queued for moderator review.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const [profileBlobRes, selfieBlobRes] = await Promise.all([
      adminClient.storage.from('profile-photos').download(primaryPhoto.storage_path),
      adminClient.storage.from('verification-selfies').download(verReq.selfie_storage_path),
    ]);

    if (profileBlobRes.error || selfieBlobRes.error || !profileBlobRes.data || !selfieBlobRes.data) {
      return new Response(
        JSON.stringify({ status: 'pending', auto: false, reason: 'Queued for moderator review.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const profileBytes = new Uint8Array(await profileBlobRes.data.arrayBuffer());
    const selfieBytes = new Uint8Array(await selfieBlobRes.data.arrayBuffer());

    const geminiResp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `You are an identity verification system for a dating app.
Image 1 is the user's primary profile photo. Image 2 is their newly submitted verification selfie.
Pose prompt requested: "${verReq.pose_prompt || 'Look directly at the camera with a natural smile'}".

Carefully evaluate:
1. Are Image 1 and Image 2 the exact same real adult person?
2. Is Image 2 a genuine live selfie (not a photo of another screen, printed photo, AI avatar, cartoon, or obstructed face)?
3. Does Image 2 reasonably follow the pose prompt?

Respond ONLY with strict JSON:
{
  "is_same_person": boolean,
  "is_live_selfie": boolean,
  "matches_pose": boolean,
  "confidence": number (0.0 to 1.0),
  "reason": string (concise 1-sentence explanation)
}`,
                },
                {
                  inlineData: {
                    mimeType: detectMime(primaryPhoto.storage_path, profileBlobRes.data.type),
                    data: bytesToBase64(profileBytes),
                  },
                },
                {
                  inlineData: {
                    mimeType: detectMime(verReq.selfie_storage_path, selfieBlobRes.data.type),
                    data: bytesToBase64(selfieBytes),
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    if (!geminiResp.ok) {
      console.error('[verify-selfie] Gemini API error', geminiResp.status);
      return new Response(
        JSON.stringify({ status: 'pending', auto: false, reason: 'Queued for moderator review.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const geminiData = await geminiResp.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    let match: FaceMatchResult;
    try {
      match = JSON.parse(rawText) as FaceMatchResult;
    } catch {
      return new Response(
        JSON.stringify({ status: 'pending', auto: false, reason: 'Queued for moderator review.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const now = new Date().toISOString();
    const confidence = typeof match.confidence === 'number' ? match.confidence : 0;

    if (match.is_same_person && match.is_live_selfie && confidence >= 0.8) {
      await Promise.all([
        adminClient
          .from('verification_requests')
          .update({ status: 'approved', reviewed_at: now })
          .eq('id', verReq.id),
        adminClient.from('profile_verifications').upsert(
          { user_id: user.id, selfie_verified: true, verified_at: now, updated_at: now },
          { onConflict: 'user_id' }
        ),
        adminClient
          .from('profiles')
          .update({ is_verified: true, verification_level: 'selfie' })
          .eq('id', user.id),
        adminClient.from('audit_logs').insert({
          actor_id: user.id,
          action: 'verification.auto_approved',
          target_type: 'verification_request',
          target_id: verReq.id,
          metadata: { confidence, reason: match.reason },
        }),
        adminClient.from('notifications').insert({
          user_id: user.id,
          type: 'verification',
          title: 'Profile Verified!',
          body: 'Your selfie verification was automatically approved.',
        }),
      ]);

      return new Response(
        JSON.stringify({ status: 'approved', auto: true, confidence, reason: match.reason }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if ((match.is_same_person === false && confidence >= 0.7) || match.is_live_selfie === false) {
      const rejectionReason =
        match.reason || 'Selfie did not clearly match your primary profile photo. Please try again.';

      await Promise.all([
        adminClient
          .from('verification_requests')
          .update({ status: 'rejected', rejection_reason: rejectionReason, reviewed_at: now })
          .eq('id', verReq.id),
        adminClient.from('audit_logs').insert({
          actor_id: user.id,
          action: 'verification.auto_rejected',
          target_type: 'verification_request',
          target_id: verReq.id,
          metadata: { confidence, reason: rejectionReason },
        }),
        adminClient.from('notifications').insert({
          user_id: user.id,
          type: 'verification',
          title: 'Verification Update',
          body: rejectionReason,
        }),
      ]);

      return new Response(
        JSON.stringify({ status: 'rejected', auto: true, confidence, reason: rejectionReason }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ status: 'pending', auto: false, confidence, reason: 'Queued for moderator review.' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[verify-selfie] error', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
