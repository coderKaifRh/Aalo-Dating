import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import webpush from 'npm:web-push@3.6.7';

interface NotificationRecord {
  id: string;
  user_id: string;
  type: string;
  reference_id?: string | null;
  title: string;
  body: string;
}

function resolveTargetUrl(record: NotificationRecord): string {
  switch (record.type) {
    case 'like':
    case 'super_like':
      return '/app/likes';
    case 'match':
      return '/app/matches';
    case 'message':
      return record.reference_id ? `/app/messages/${record.reference_id}` : '/app/messages';
    default:
      return '/app/discover';
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@aalo.app';

    // Authenticate caller via webhook secret or service role bearer token
    const providedSecret = req.headers.get('x-webhook-secret');
    const authHeader = req.headers.get('Authorization');
    const isAuthorized =
      (webhookSecret && providedSecret === webhookSecret) ||
      authHeader === `Bearer ${supabaseServiceKey}`;

    if (!isAuthorized) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!vapidPublicKey || !vapidPrivateKey) {
      return new Response(JSON.stringify({ skipped: true, reason: 'VAPID keys not configured' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const body = await req.json();
    const record = (body?.record ?? body) as NotificationRecord | undefined;
    if (!record?.user_id || !record?.title) {
      return new Response(JSON.stringify({ error: 'Invalid notification payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data: subs, error: subErr } = await adminClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', record.user_id);

    if (subErr || !subs || subs.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const pushPayload = JSON.stringify({
      title: record.title,
      body: record.body,
      url: resolveTargetUrl(record),
      tag: `aalo-${record.type}-${record.reference_id ?? record.id}`,
    });

    let sent = 0;
    const staleIds: string[] = [];

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            pushPayload
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          } else {
            console.error('[send-push] delivery error', statusCode, err);
          }
        }
      })
    );

    if (staleIds.length > 0) {
      await adminClient.from('push_subscriptions').delete().in('id', staleIds);
    }

    return new Response(JSON.stringify({ sent, cleaned: staleIds.length }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[send-push] error', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
