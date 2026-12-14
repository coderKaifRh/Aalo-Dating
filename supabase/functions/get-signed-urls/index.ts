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

const SAFE_STORAGE_PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-zA-Z0-9._-]+$/;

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

    const { bucket, paths } = (await req.json()) as { bucket: string; paths: string[] };
    if (!['profile-photos', 'chat-attachments', 'verification-selfies'].includes(bucket) || !Array.isArray(paths)) {
      return new Response(JSON.stringify({ error: 'Invalid request' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Ensure caller has an active account (unless admin)
    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('account_status')
      .eq('id', user.id)
      .maybeSingle();
    const { data: callerAdmin } = await adminClient
      .from('admin_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    const isAdmin = Boolean(callerAdmin?.role);
    if (!isAdmin && callerProfile && callerProfile.account_status !== 'active') {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const urls: Record<string, string> = {};

    for (const p of paths.slice(0, 30)) {
      if (typeof p !== 'string' || p.includes('..') || !SAFE_STORAGE_PATH_RE.test(p)) {
        continue;
      }
      const folderOwner = p.split('/')[0];
      let authorized = folderOwner === user.id || isAdmin;

      if (!authorized && bucket === 'chat-attachments') {
        const { data: cp } = await adminClient
          .from('conversation_participants')
          .select('user_id')
          .eq('conversation_id', folderOwner)
          .eq('user_id', user.id)
          .maybeSingle();
        authorized = Boolean(cp);
      } else if (!authorized && bucket === 'profile-photos') {
        const { data: visible } = await adminClient.rpc('is_profile_photo_visible', {
          p_owner_id: folderOwner,
          p_viewer_id: user.id,
        });
        authorized = Boolean(visible);
      }

      if (authorized) {
        const { data: signed } = await adminClient.storage.from(bucket).createSignedUrl(p, 900);
        if (signed?.signedUrl) urls[p] = signed.signedUrl;
      }
    }

    return new Response(JSON.stringify({ urls }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[get-signed-urls] error', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
