import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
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
    const urls: Record<string, string> = {};

    for (const p of paths.slice(0, 30)) {
      const folderOwner = p.split('/')[0];
      let authorized = folderOwner === user.id;

      if (!authorized && bucket === 'chat-attachments') {
        const { data: cp } = await adminClient
          .from('conversation_participants')
          .select('user_id')
          .eq('conversation_id', folderOwner)
          .eq('user_id', user.id)
          .maybeSingle();
        authorized = Boolean(cp);
      } else if (!authorized && bucket === 'profile-photos') {
        // Check if active profile or admin
        const { data: prof } = await adminClient
          .from('profiles')
          .select('account_status')
          .eq('id', folderOwner)
          .maybeSingle();
        authorized = prof?.account_status === 'active';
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
