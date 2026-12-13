import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs
    .readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY;

async function main() {
  const clientA = createClient(url, key);
  const clientB = createClient(url, key);

  const emailA = process.env.TEST_USER_A_EMAIL;
  const passA = process.env.TEST_USER_A_PASSWORD;
  const emailB = process.env.TEST_USER_B_EMAIL;
  const passB = process.env.TEST_USER_B_PASSWORD;

  if (!emailA || !passA || !emailB || !passB) {
    console.log(
      'Set TEST_USER_A_EMAIL, TEST_USER_A_PASSWORD, TEST_USER_B_EMAIL, TEST_USER_B_PASSWORD to run live multi-user matching & messaging test.'
    );
    process.exit(0);
  }

  const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA });
  if (errA || !authA.user) throw new Error('User A sign-in failed: ' + errA?.message);

  const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB });
  if (errB || !authB.user) throw new Error('User B sign-in failed: ' + errB?.message);

  console.log('Signed in User A:', authA.user.id, 'and User B:', authB.user.id);

  // Discovery check
  const { data: deckA, error: deckErr } = await clientA.rpc('get_discovery_profiles', { p_limit: 20, p_mode: 'discover' });
  if (deckErr) throw new Error('Discovery failed: ' + deckErr.message);
  console.log('User A discovery count:', deckA.length);

  // Mutual swipe -> atomic match
  await clientA.rpc('perform_swipe', { p_swiped_id: authB.user.id, p_direction: 'like' });
  const { data: matchRes, error: matchErr } = await clientB.rpc('perform_swipe', {
    p_swiped_id: authA.user.id,
    p_direction: 'like',
  });
  if (matchErr) throw new Error('Swipe failed: ' + matchErr.message);
  console.log('Swipe B->A result:', matchRes);

  if (matchRes?.conversation_id) {
    const { data: msg, error: msgErr } = await clientA
      .from('messages')
      .insert({
        conversation_id: matchRes.conversation_id,
        sender_id: authA.user.id,
        content: 'Assalamu Alaikum! Integration test message.',
        message_type: 'text',
      })
      .select()
      .single();
    if (msgErr) throw new Error('Message send failed: ' + msgErr.message);
    console.log('Message sent:', msg.id);

    const { data: readBack, error: readErr } = await clientB
      .from('messages')
      .select('id, content')
      .eq('conversation_id', matchRes.conversation_id);
    if (readErr) throw new Error('Message read failed: ' + readErr.message);
    console.log('User B read messages:', readBack.length);
  }

  console.log('ALL LIVE INTEGRATION CHECKS PASSED');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
