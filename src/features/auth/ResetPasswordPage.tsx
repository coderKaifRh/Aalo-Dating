import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/components/common/BrandLogo';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      setError(err.message);
      return;
    }
    notify('Password updated', 'success', 'You can now sign in with your new password.');
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center py-12 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white rounded-3xl p-8 shadow-xl border border-slate-100">
        <div className="flex justify-center mb-6"><BrandLogo /></div>
        <h1 className="font-display text-2xl font-bold text-center">Set new password</h1>
        {error && <p className="mt-3 text-xs text-rose-600 text-center">{error}</p>}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="new-password" className="block text-sm font-medium text-slate-700">New Password</label>
            <input
              id="new-password"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
            />
          </div>
          <button type="submit" className="w-full py-3 rounded-full text-sm font-semibold text-white gradient-brand">
            Update Password
          </button>
        </form>
      </div>
    </div>
  );
};
