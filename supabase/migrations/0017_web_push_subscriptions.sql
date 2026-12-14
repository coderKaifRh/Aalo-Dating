-- ============================================================================
-- Aalo Dating Platform - 0017 Web Push Subscriptions & Message Notifications
-- ============================================================================

-- 1. Store browser Web Push subscriptions per user device
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions FOR ALL
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 2. Automatically create a notification row when a new message is sent
--    so both in-app sound and background Web Push fire for messages too.
CREATE OR REPLACE FUNCTION public.notify_on_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient_id uuid;
  v_sender_name text;
  v_notify_messages boolean;
  v_preview text;
BEGIN
  IF NEW.message_type = 'system' THEN
    RETURN NEW;
  END IF;

  SELECT cp.user_id INTO v_recipient_id
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
  LIMIT 1;

  IF v_recipient_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(ups.notify_messages, true) INTO v_notify_messages
  FROM public.user_privacy_settings ups
  WHERE ups.user_id = v_recipient_id;

  IF NOT COALESCE(v_notify_messages, true) THEN
    RETURN NEW;
  END IF;

  SELECT p.display_name INTO v_sender_name
  FROM public.profiles p
  WHERE p.id = NEW.sender_id;

  v_preview := CASE
    WHEN NEW.message_type = 'image' THEN 'Sent you a photo'
    ELSE left(NEW.content, 100)
  END;

  INSERT INTO public.notifications (user_id, type, actor_id, reference_id, title, body)
  VALUES (
    v_recipient_id,
    'message',
    NEW.sender_id,
    NEW.conversation_id,
    COALESCE(v_sender_name, 'New Message'),
    v_preview
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_new_message ON public.messages;
CREATE TRIGGER trg_notify_on_new_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_new_message();
