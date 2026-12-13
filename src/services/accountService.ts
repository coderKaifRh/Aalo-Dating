import { supabase } from '@/lib/supabase/client';

const USER_OWNED_BUCKETS = ['profile-photos', 'verification-selfies'] as const;

async function cleanupUserStorage(userId: string): Promise<void> {
  await Promise.all(
    USER_OWNED_BUCKETS.map(async (bucket) => {
      try {
        const { data: files } = await supabase.storage.from(bucket).list(userId, { limit: 1000 });
        if (files && files.length > 0) {
          const paths = files.map((f) => `${userId}/${f.name}`);
          await supabase.storage.from(bucket).remove(paths);
        }
      } catch {
        // Best-effort storage cleanup; do not block account deletion
      }
    })
  );
}

function isMissingRpcError(error: { code?: string; message?: string }): boolean {
  const msg = error.message?.toLowerCase() ?? '';
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/**
 * Permanently deletes the currently authenticated user's account.
 * Tries the `delete-account` Edge Function first, and falls back to
 * client-side storage cleanup + the `delete_my_account` RPC if the
 * Edge Function is not deployed or unreachable.
 */
export async function deleteCurrentAccount(
  reason = 'User initiated deletion from settings'
): Promise<void> {
  const { data: fnData, error: fnError } = await supabase.functions.invoke('delete-account', {
    body: { reason },
  });

  if (!fnError && fnData?.deleted) {
    return;
  }

  // Fallback when Edge Function is not deployed, unreachable, or fails
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (userErr || !userId) {
    throw new Error('Please sign in again and retry account deletion.');
  }

  await cleanupUserStorage(userId);

  const { data: rpcData, error: rpcError } = await supabase.rpc('delete_my_account', {
    p_reason: reason,
  });

  if (rpcError) {
    if (isMissingRpcError(rpcError)) {
      throw new Error(
        'Account deletion backend is not configured yet. Please run migration 0011_delete_account_rpc.sql in Supabase SQL Editor or deploy the delete-account Edge Function.'
      );
    }
    throw new Error(rpcError.message || 'Failed to delete account');
  }

  if (!rpcData?.deleted) {
    throw new Error('Failed to delete account');
  }
}
