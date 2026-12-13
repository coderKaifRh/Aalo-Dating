import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, getUserMock, rpcMock, storageListMock, storageRemoveMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  getUserMock: vi.fn(),
  rpcMock: vi.fn(),
  storageListMock: vi.fn(),
  storageRemoveMock: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    functions: { invoke: invokeMock },
    auth: { getUser: getUserMock },
    rpc: rpcMock,
    storage: {
      from: () => ({
        list: storageListMock,
        remove: storageRemoveMock,
      }),
    },
  },
}));

import { deleteCurrentAccount } from '@/services/accountService';

describe('deleteCurrentAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('succeeds when the delete-account Edge Function succeeds', async () => {
    invokeMock.mockResolvedValueOnce({ data: { deleted: true }, error: null });

    await expect(deleteCurrentAccount('test reason')).resolves.toBeUndefined();

    expect(invokeMock).toHaveBeenCalledWith('delete-account', {
      body: { reason: 'test reason' },
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('falls back to storage cleanup and delete_my_account RPC when Edge Function fails', async () => {
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: new Error('Failed to send a request to the Edge Function'),
    });
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: 'user-123' } },
      error: null,
    });
    storageListMock
      .mockResolvedValueOnce({ data: [{ name: 'photo1.jpg' }] })
      .mockResolvedValueOnce({ data: [] });
    storageRemoveMock.mockResolvedValueOnce({ error: null });
    rpcMock.mockResolvedValueOnce({ data: { deleted: true }, error: null });

    await expect(deleteCurrentAccount('User initiated')).resolves.toBeUndefined();

    expect(storageListMock).toHaveBeenCalledTimes(2);
    expect(storageRemoveMock).toHaveBeenCalledWith(['user-123/photo1.jpg']);
    expect(rpcMock).toHaveBeenCalledWith('delete_my_account', {
      p_reason: 'User initiated',
    });
  });

  it('throws a clear setup error when both Edge Function and RPC are missing', async () => {
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: new Error('Failed to send a request to the Edge Function'),
    });
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: 'user-123' } },
      error: null,
    });
    storageListMock.mockResolvedValue({ data: [] });
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.delete_my_account' },
    });

    await expect(deleteCurrentAccount()).rejects.toThrow('0011_delete_account_rpc.sql');
  });
});
