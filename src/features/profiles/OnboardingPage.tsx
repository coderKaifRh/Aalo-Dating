import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { calculateAgeFromDob, genderEnum, intentionEnum } from '@/lib/validation/schemas';
import { SUPPORTED_COUNTRIES, getCountryByCode } from '@/lib/config/regions';
import { HOBBY_OPTIONS, PROFILE_PROMPT_QUESTIONS } from '@/lib/config/prompts';

const onboardingSchema = z.object({
  display_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(40),
  date_of_birth: z.string().refine((val) => {
    const age = calculateAgeFromDob(val);
    return age >= 18 && age <= 100;
  }, 'You must be at least 18 years old'),
  gender: genderEnum,
  interested_in: z.array(genderEnum).min(1, 'Select at least one preference'),
  relationship_intention: intentionEnum,
  country_code: z.string().min(2).max(3),
  city: z.string().min(2).max(80),
  bio: z.string().trim().max(500),
});

type OnboardingValues = z.infer<typeof onboardingSchema>;

export const OnboardingPage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [hobbies, setHobbies] = useState<string[]>(['Live Music', 'Specialty Coffee']);
  const [promptQuestion, setPromptQuestion] = useState<string>(PROFILE_PROMPT_QUESTIONS[0]);
  const [promptAnswer, setPromptAnswer] = useState('');

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      display_name: typeof meta.display_name === 'string' ? meta.display_name : (user?.user_metadata?.full_name as string) || '',
      date_of_birth: typeof meta.date_of_birth === 'string' ? meta.date_of_birth : '',
      gender: (meta.gender as OnboardingValues['gender']) || 'woman',
      interested_in: Array.isArray(meta.interested_in) ? (meta.interested_in as OnboardingValues['interested_in']) : ['man'],
      relationship_intention: 'long_term',
      country_code: typeof meta.country_code === 'string' ? meta.country_code : 'BD',
      city: typeof meta.city === 'string' ? meta.city : 'Dhaka',
      bio: '',
    },
  });

  const selectedCountry = watch('country_code') || 'BD';
  const countryConfig = getCountryByCode(selectedCountry);
  const interestedIn = watch('interested_in');

  const toggleInterested = (g: 'woman' | 'man' | 'non_binary' | 'other') => {
    const next = interestedIn.includes(g)
      ? interestedIn.filter((x) => x !== g)
      : [...interestedIn, g];
    setValue('interested_in', next, { shouldValidate: true });
  };

  const onSubmit = async (values: OnboardingValues) => {
    if (!user?.id) return;
    setSaving(true);
    try {
      const cityObj = countryConfig.cities.find((c) => c.name === values.city) ?? countryConfig.cities[0];

      const prompts = promptAnswer.trim()
        ? [{ question: promptQuestion, answer: promptAnswer.trim() }]
        : [];

      const { error } = await supabase.from('profiles').upsert({
        id: user.id,
        display_name: values.display_name,
        date_of_birth: values.date_of_birth,
        gender: values.gender,
        interested_in: values.interested_in,
        relationship_intention: values.relationship_intention,
        bio: values.bio,
        hobbies,
        prompts,
        country_code: values.country_code,
        city: cityObj.name,
        timezone: cityObj.timezone,
        lat_fuzzy: cityObj.latFuzzy,
        lng_fuzzy: cityObj.lngFuzzy,
      });

      if (error) throw error;

      await Promise.all([
        supabase.from('user_preferences').upsert({
          user_id: user.id,
          interested_in: values.interested_in,
        }),
        supabase.from('user_privacy_settings').upsert({ user_id: user.id }),
        supabase.from('discovery_locations').upsert({
          user_id: user.id,
          mode: 'actual',
          city: cityObj.name,
          country_code: values.country_code,
          lat_fuzzy: cityObj.latFuzzy,
          lng_fuzzy: cityObj.lngFuzzy,
        }),
        supabase.from('profile_verifications').upsert({
          user_id: user.id,
          email_verified: Boolean(user.email_confirmed_at),
        }),
      ]);

      await refreshProfile();
      notify('Profile completed!', 'success', 'You can now add photos and start discovering.');
      navigate('/app/profile');
    } catch (err) {
      notify('Could not save profile', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto bg-white rounded-3xl p-8 border border-slate-100 shadow-sm space-y-6">
      <div className="flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-2xl gradient-brand text-white flex items-center justify-center">
          <Sparkles className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold">Complete Your Profile</h1>
          <p className="text-xs text-slate-500">Tell us about yourself before entering Discover.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700">Display Name</label>
          <input {...register('display_name')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" />
          {errors.display_name && <p className="text-xs text-rose-600 mt-1">{errors.display_name.message}</p>}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Date of Birth (18+)</label>
            <input type="date" {...register('date_of_birth')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" />
            {errors.date_of_birth && <p className="text-xs text-rose-600 mt-1">{errors.date_of_birth.message}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">I am</label>
            <select {...register('gender')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white">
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
                  onClick={() => toggleInterested(opt.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                    active ? 'bg-[#FF4D78] text-white border-[#FF4D78]' : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {errors.interested_in && <p className="text-xs text-rose-600 mt-1">{errors.interested_in.message}</p>}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Country</label>
            <select
              {...register('country_code')}
              onChange={(e) => {
                const code = e.target.value;
                setValue('country_code', code);
                setValue('city', getCountryByCode(code).cities[0].name);
              }}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white"
            >
              {SUPPORTED_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">City</label>
            <select {...register('city')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white">
              {countryConfig.cities.map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">Looking for</label>
          <select {...register('relationship_intention')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white">
            <option value="long_term">Long-term partner</option>
            <option value="marriage">Marriage</option>
            <option value="short_term">Short-term fun</option>
            <option value="new_friends">New friends</option>
            <option value="figuring_out">Still figuring it out</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">Short Bio</label>
          <textarea rows={2} {...register('bio')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" placeholder="Tell people a bit about yourself..." />
        </div>

        <div>
          <span className="block text-sm font-medium text-slate-700 mb-2">
            What are you into? (Music, Art, Travel...)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {HOBBY_OPTIONS.map((hobby) => {
              const active = hobbies.includes(hobby);
              return (
                <button
                  key={hobby}
                  type="button"
                  onClick={() =>
                    setHobbies((prev) => (active ? prev.filter((h) => h !== hobby) : [...prev, hobby]))
                  }
                  className={`px-3 py-1 rounded-full text-xs font-medium border ${
                    active ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]' : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  {hobby}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <label className="block text-xs font-semibold text-[#FF4D78]">Answer a Profile Question</label>
          <select
            value={promptQuestion}
            onChange={(e) => setPromptQuestion(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white"
          >
            {PROFILE_PROMPT_QUESTIONS.map((q) => (
              <option key={q} value={q}>{q}</option>
            ))}
          </select>
          <input
            type="text"
            maxLength={200}
            value={promptAnswer}
            onChange={(e) => setPromptAnswer(e.target.value)}
            placeholder="Your answer..."
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 rounded-full text-sm font-semibold text-white gradient-brand shadow-lg shadow-[#FF4D78]/25 inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          Save & Continue
        </button>
      </form>
    </div>
  );
};
