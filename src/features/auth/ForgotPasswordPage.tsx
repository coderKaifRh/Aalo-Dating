import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '@/components/common/BrandLogo';
import { supabase } from '@/lib/supabase/client';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    // Generic response prevents account enumeration
    await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center py-12 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white rounded-3xl p-8 shadow-xl border border-slate-100">
        <div className="flex justify-center mb-6"><BrandLogo /></div>
        <h1 className="font-display text-2xl font-bold text-center">Reset your password</h1>
        {submitted ? (
          <div className="mt-6 text-center space-y-4">
            <p className="text-sm text-slate-600">
              If an account exists for that email, a password recovery link has been sent.
            </p>
            <Link to="/login" className="inline-block text-sm font-semibold text-[#FF4D78] hover:underline">
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-sm font-medium text-slate-700">Email Address</label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-full text-sm font-semibold text-white gradient-brand"
            >
              Send Recovery Link
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
