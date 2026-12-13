import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Loader2, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { useToast } from '@/components/common/Toast';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { registerSchema } from '@/lib/validation/schemas';
import { SUPPORTED_COUNTRIES, getCountryByCode } from '@/lib/config/regions';

type RegisterFormValues = z.infer<typeof registerSchema>;

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      countryCode: 'BD',
      city: 'Dhaka',
      gender: 'woman',
      interestedIn: ['man'],
    },
  });

  const selectedCountry = watch('countryCode');
  const countryConfig = getCountryByCode(selectedCountry);
  const interestedIn = watch('interestedIn');

  const toggleInterestedIn = (g: 'woman' | 'man' | 'non_binary' | 'other') => {
    const next = interestedIn.includes(g)
      ? interestedIn.filter((item) => item !== g)
      : [...interestedIn, g];
    setValue('interestedIn', next, { shouldValidate: true });
  };

  const onSubmit = async (values: RegisterFormValues) => {
    if (!isSupabaseConfigured) {
      setErrorMsg(
        'Supabase is not configured yet. Add your real VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env and restart the dev server.'
      );
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const cityObj =
        countryConfig.cities.find((c) => c.name === values.city) ?? countryConfig.cities[0];

      const { data, error } = await supabase.auth.signUp({
        email: values.email,
        password: values.password,
        options: {
          emailRedirectTo: `${window.location.origin}/app/discover`,
          data: {
            display_name: values.displayName,
            date_of_birth: values.dateOfBirth,
            gender: values.gender,
            interested_in: values.interestedIn,
            country_code: values.countryCode,
            city: cityObj.name,
            timezone: cityObj.timezone,
            lat_fuzzy: cityObj.latFuzzy,
            lng_fuzzy: cityObj.lngFuzzy,
          },
        },
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (data.session && data.user) {
        // Initialize profile records if session is immediately active
        await supabase.from('profiles').upsert({
          id: data.user.id,
          display_name: values.displayName,
          date_of_birth: values.dateOfBirth,
          gender: values.gender,
          interested_in: values.interestedIn,
          country_code: values.countryCode,
          city: cityObj.name,
          timezone: cityObj.timezone,
          lat_fuzzy: cityObj.latFuzzy,
          lng_fuzzy: cityObj.lngFuzzy,
        });
        await Promise.all([
          supabase.from('user_preferences').upsert({
            user_id: data.user.id,
            interested_in: values.interestedIn,
          }),
          supabase.from('user_privacy_settings').upsert({ user_id: data.user.id }),
          supabase.from('discovery_locations').upsert({
            user_id: data.user.id,
            mode: 'actual',
            city: cityObj.name,
            country_code: values.countryCode,
            lat_fuzzy: cityObj.latFuzzy,
            lng_fuzzy: cityObj.lngFuzzy,
          }),
          supabase.from('profile_verifications').upsert({
            user_id: data.user.id,
            email_verified: Boolean(data.user.email_confirmed_at),
          }),
        ]);
      }

      if (data.session) {
        await supabase.auth.signOut();
        notify('Account created!', 'success', 'You can now sign in with your email and password.');
        navigate('/login');
        return;
      }

      notify(
        'Account created!',
        'success',
        'Check your inbox to verify your email address before signing in.'
      );
      navigate('/verify-email');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className="sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="flex justify-center">
          <Link to="/"><BrandLogo size="lg" /></Link>
        </div>
        <h1 className="mt-6 text-center font-display text-3xl font-bold text-[#202124]">
          Create your free account
        </h1>
        <p className="mt-2 text-center text-sm text-slate-600">
          Adults 18+ only. All features included free.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-lg bg-white rounded-3xl p-8 shadow-xl border border-slate-100">
        {errorMsg && (
          <div role="alert" className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="displayName" className="block text-sm font-medium text-slate-700">Display Name</label>
            <input
              id="displayName"
              type="text"
              {...register('displayName')}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              placeholder="e.g., Nafisa"
            />
            {errors.displayName && <p className="mt-1 text-xs text-rose-600">{errors.displayName.message}</p>}
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">Email Address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              {...register('email')}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              placeholder="you@example.com"
            />
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">Password</label>
              <div className="relative mt-1">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  {...register('password')}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Toggle password visibility"
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
            </div>
            <div>
              <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700">Confirm Password</label>
              <input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                {...register('confirmPassword')}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              />
              {errors.confirmPassword && <p className="mt-1 text-xs text-rose-600">{errors.confirmPassword.message}</p>}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="dateOfBirth" className="block text-sm font-medium text-slate-700">Date of Birth (18+)</label>
              <input
                id="dateOfBirth"
                type="date"
                {...register('dateOfBirth')}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              />
              {errors.dateOfBirth && <p className="mt-1 text-xs text-rose-600">{errors.dateOfBirth.message}</p>}
            </div>

            <div>
              <label htmlFor="gender" className="block text-sm font-medium text-slate-700">I am</label>
              <select
                id="gender"
                {...register('gender')}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              >
                <option value="woman">Woman</option>
                <option value="man">Man</option>
                <option value="non_binary">Non-binary</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Interested in</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  { id: 'woman', label: 'Women' },
                  { id: 'man', label: 'Men' },
                  { id: 'non_binary', label: 'Non-binary' },
                  { id: 'other', label: 'Other' },
                ] as const
              ).map((opt) => {
                const active = interestedIn.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleInterestedIn(opt.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#FF4D78] text-white border-[#FF4D78]'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {errors.interestedIn && <p className="mt-1 text-xs text-rose-600">{errors.interestedIn.message}</p>}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="countryCode" className="block text-sm font-medium text-slate-700">Country</label>
              <select
                id="countryCode"
                {...register('countryCode')}
                onChange={(e) => {
                  const code = e.target.value;
                  setValue('countryCode', code);
                  const c = getCountryByCode(code);
                  setValue('city', c.cities[0].name);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              >
                {SUPPORTED_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="city" className="block text-sm font-medium text-slate-700">City</label>
              <select
                id="city"
                {...register('city')}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              >
                {countryConfig.cities.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-start gap-2.5 pt-2 cursor-pointer">
            <input type="checkbox" {...register('acceptTerms')} className="mt-1 rounded border-slate-300 text-[#FF4D78]" />
            <span className="text-xs text-slate-600 leading-relaxed">
              I confirm I am at least 18 years old and agree to the{' '}
              <Link to="/terms" className="text-[#FF4D78] underline">Terms of Service</Link> and{' '}
              <Link to="/privacy" className="text-[#FF4D78] underline">Privacy Policy</Link>.
            </span>
          </label>
          {errors.acceptTerms && <p className="text-xs text-rose-600">{errors.acceptTerms.message}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-full text-sm font-semibold text-white gradient-brand shadow-lg shadow-[#FF4D78]/25 hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Create Account
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#FF4D78] hover:underline">Log in</Link>
        </p>
      </div>
    </div>
  );
};
