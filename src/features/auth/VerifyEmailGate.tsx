import React, { useState } from 'react';
import { MailCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { BrandLogo } from '@/components/common/BrandLogo';

export const VerifyEmailGate: React.FC = () => {
  const { user, signOut } = useAuth();
  const { notify } = useToast();
  const [sending, setSending] = useState(false);

  const handleResend = async () => {
    if (!user?.email) return;
    setSending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: user.email,
      });
      if (error) throw error;
      notify('Verification email sent', 'success', 'Check your inbox and spam folder.');
    } catch (err) {
      notify('Could not resend', 'error', err instanceof Error ? err.message : 'Try again shortly');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center py-12 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white rounded-3xl p-8 shadow-xl border border-slate-100 text-center">
        <div className="flex justify-center mb-4"><BrandLogo size="sm" /></div>
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-[#FF4D78] flex items-center justify-center mx-auto">
          <MailCheck className="w-7 h-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold">Verify your email</h1>
        <p className="mt-2 text-sm text-slate-600">
          To keep Aalo safe and spam-free, you must verify your email address{' '}
          {user?.email ? <strong className="text-[#202124]">{user.email}</strong> : ''} before
          browsing profiles or messaging.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleResend}
            disabled={sending}
            className="w-full py-2.5 rounded-full text-sm font-semibold text-white gradient-brand flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${sending ? 'animate-spin' : ''}`} />
            Resend Verification Email
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full py-2.5 rounded-full text-sm font-medium text-slate-600 border border-slate-200 hover:bg-slate-50"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};
