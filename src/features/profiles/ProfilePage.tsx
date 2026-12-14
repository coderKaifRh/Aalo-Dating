import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Camera,
  CheckCircle2,
  Eye,
  Loader2,
  ShieldCheck,
  Star,
  Trash2,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { SUPPORTED_COUNTRIES, getCountryByCode } from '@/lib/config/regions';
import { HOBBY_OPTIONS, PROFILE_PROMPT_QUESTIONS } from '@/lib/config/prompts';
import { profileUpdateSchema } from '@/lib/validation/schemas';
import { fetchSignedUrls, uploadValidatedImage } from '@/services/mediaService';
import { OnboardingPage } from '@/features/profiles/OnboardingPage';
import type { Interest, ProfilePrompt, UserPhoto } from '@/types/database';

type ProfileFormValues = z.infer<typeof profileUpdateSchema>;

export const ProfilePage: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { notify } = useToast();
  const [photos, setPhotos] = useState<UserPhoto[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [interests, setInterests] = useState<Interest[]>([]);
  const [selectedInterestIds, setSelectedInterestIds] = useState<string[]>([]);
  const [selectedHobbies, setSelectedHobbies] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<ProfilePrompt[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<{
    status: 'pending' | 'approved' | 'rejected';
    rejection_reason?: string | null;
  } | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileUpdateSchema),
  });

  useEffect(() => {
    if (profile) {
      setSelectedHobbies(profile.hobbies ?? []);
      setPrompts(Array.isArray(profile.prompts) ? profile.prompts : []);
      reset({
        display_name: profile.display_name,
        gender: profile.gender,
        interested_in: profile.interested_in,
        bio: profile.bio,
        occupation: profile.occupation,
        education: profile.education,
        languages: profile.languages,
        relationship_intention: profile.relationship_intention,
        height_cm: profile.height_cm,
        country_code: profile.country_code,
        city: profile.city,
      });
    }
  }, [profile, reset]);

  useEffect(() => {
    if (!user?.id) return;
    Promise.all([
      supabase.from('user_photos').select('*').eq('user_id', user.id).order('position'),
      supabase.from('interests').select('*').order('category'),
      supabase.from('user_interests').select('interest_id').eq('user_id', user.id),
      supabase
        .from('verification_requests')
        .select('status, rejection_reason')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]).then(async ([phRes, intRes, uiRes, verRes]) => {
      const ph = (phRes.data ?? []) as UserPhoto[];
      setPhotos(ph);
      if (ph.length > 0) {
        const urls = await fetchSignedUrls('profile-photos', ph.map((p) => p.storage_path));
        setSignedUrls(urls);
      }
      setInterests((intRes.data ?? []) as Interest[]);
      setSelectedInterestIds((uiRes.data ?? []).map((r: { interest_id: string }) => r.interest_id));
      if (verRes.data) {
        setVerificationStatus(
          verRes.data as { status: 'pending' | 'approved' | 'rejected'; rejection_reason?: string | null }
        );
      }
    });
  }, [user?.id]);

  const selectedCountry = watch('country_code') || 'BD';
  const countryConfig = getCountryByCode(selectedCountry);

  const onSaveProfile = async (values: ProfileFormValues) => {
    if (!user?.id) return;
    setSaving(true);
    try {
      const cityObj = countryConfig.cities.find((c) => c.name === values.city) ?? countryConfig.cities[0];
      const cleanPrompts = prompts.filter((p) => p.question && p.answer.trim().length > 0).slice(0, 3);
      const { error } = await supabase
        .from('profiles')
        .update({
          ...values,
          hobbies: selectedHobbies,
          prompts: cleanPrompts,
          timezone: cityObj.timezone,
          lat_fuzzy: cityObj.latFuzzy,
          lng_fuzzy: cityObj.lngFuzzy,
        })
        .eq('id', user.id);

      if (error) throw error;

      // Sync interests
      await supabase.from('user_interests').delete().eq('user_id', user.id);
      if (selectedInterestIds.length > 0) {
        await supabase.from('user_interests').insert(
          selectedInterestIds.map((interest_id) => ({ user_id: user.id, interest_id }))
        );
      }

      await refreshProfile();
      notify('Profile updated', 'success');
    } catch (err) {
      notify('Update failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    if (photos.length >= 6) {
      notify('Photo limit reached', 'error', 'Maximum 6 photos allowed.');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadValidatedImage(file, 'profile-photos');
      const isPrimary = photos.length === 0;
      const { data: inserted, error } = await supabase
        .from('user_photos')
        .insert({
          user_id: user.id,
          storage_path: uploaded.storage_path,
          position: photos.length,
          is_primary: isPrimary,
        })
        .select()
        .single();

      if (error) throw error;
      const newPhoto = inserted as UserPhoto;
      setPhotos((prev) => [...prev, newPhoto]);
      if (uploaded.signed_url) {
        setSignedUrls((prev) => ({ ...prev, [newPhoto.storage_path]: uploaded.signed_url! }));
      }
      notify('Photo uploaded', 'success', 'EXIF metadata stripped for your privacy.');
    } catch (err) {
      notify('Upload failed', 'error', err instanceof Error ? err.message : 'Invalid image');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const setPrimaryPhoto = async (photoId: string) => {
    if (!user?.id) return;
    await supabase.from('user_photos').update({ is_primary: false }).eq('user_id', user.id);
    await supabase.from('user_photos').update({ is_primary: true }).eq('id', photoId);
    setPhotos((prev) => prev.map((p) => ({ ...p, is_primary: p.id === photoId })));
  };

  const movePhoto = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= photos.length) return;
    const copy = [...photos];
    [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
    const reordered = copy.map((p, i) => ({ ...p, position: i }));
    setPhotos(reordered);
    await Promise.all(
      reordered.map((p) => supabase.from('user_photos').update({ position: p.position }).eq('id', p.id))
    );
  };

  const removePhoto = async (photo: UserPhoto) => {
    await supabase.from('user_photos').delete().eq('id', photo.id);
    setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    notify('Photo removed', 'info');
  };

  const handleSelfieVerification = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    if (photos.length === 0) {
      setVerificationStatus({
        status: 'rejected',
        rejection_reason: 'Please upload at least one profile photo first so we can match your face.',
      });
      e.target.value = '';
      return;
    }
    setVerifying(true);
    try {
      const uploaded = await uploadValidatedImage(file, 'verification-selfies');
      const { data: inserted, error } = await supabase
        .from('verification_requests')
        .insert({
          user_id: user.id,
          verification_type: 'selfie',
          selfie_storage_path: uploaded.storage_path,
          pose_prompt: 'Look directly at the camera with a natural smile',
        })
        .select('id')
        .single();
      if (error || !inserted) throw error ?? new Error('Failed to create verification request');

      const { data: fnData, error: fnError } = await supabase.functions.invoke('verify-selfie', {
        body: { requestId: inserted.id },
      });

      if (fnError) {
        setVerificationStatus({
          status: 'rejected',
          rejection_reason: fnError.message || 'Verification failed. Please try again.',
        });
      } else if (fnData?.status === 'approved') {
        setVerificationStatus({ status: 'approved' });
        await refreshProfile();
        notify('Profile verified!', 'success');
      } else if (fnData?.status === 'rejected') {
        setVerificationStatus({ status: 'rejected', rejection_reason: fnData.reason });
      } else {
        setVerificationStatus({
          status: 'rejected',
          rejection_reason: fnData?.reason || 'Verification could not be completed. Please try again.',
        });
      }
    } catch (err) {
      notify('Submission failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setVerifying(false);
      e.target.value = '';
    }
  };

  if (!profile) {
    return <OnboardingPage />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Your Profile</h1>
          <p className="text-sm text-slate-600">Manage your photos, interests, and verification.</p>
        </div>
        <button
          type="button"
          onClick={() => setPreviewMode((m) => !m)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-slate-200 bg-white text-sm font-semibold hover:bg-slate-50"
        >
          <Eye className="w-4 h-4" />
          {previewMode ? 'Edit Profile' : 'Preview Card'}
        </button>
      </div>

      {previewMode ? (
        <div className="max-w-md mx-auto bg-white rounded-3xl overflow-hidden shadow-xl border border-slate-100">
          <div className="h-[420px] bg-slate-200 relative">
            {photos[0] && signedUrls[photos[0].storage_path] ? (
              <img
                src={signedUrls[photos[0].storage_path]}
                alt={profile.display_name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-5xl font-bold">
                {profile.display_name[0]}
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-6 text-white">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-2xl font-bold">{profile.display_name}</h2>
                {profile.is_verified && <ShieldCheck className="w-5 h-5 text-sky-400" />}
              </div>
              <p className="text-sm text-white/85">{profile.city}, {profile.country_code}</p>
            </div>
          </div>
          <div className="p-6 space-y-3">
            <p className="text-sm text-slate-700">{profile.bio || 'No bio yet.'}</p>
            {selectedHobbies.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedHobbies.map((h) => (
                  <span key={h} className="px-2.5 py-0.5 rounded-full bg-rose-50 text-[#FF4D78] text-xs font-medium">{h}</span>
                ))}
              </div>
            )}
            {prompts.filter((p) => p.answer.trim()).map((p, idx) => (
              <div key={idx} className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <p className="text-[11px] font-semibold text-[#8B5CF6]">{p.question}</p>
                <p className="text-sm text-[#202124] mt-0.5">{p.answer}</p>
              </div>
            ))}
            {profile.occupation && <p className="text-xs text-slate-500">Work: {profile.occupation}</p>}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Photos & Verification */}
          <div className="space-y-6">
            <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-base">Photos ({photos.length}/6)</h2>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-white gradient-brand cursor-pointer">
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  Add Photo
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoUpload} disabled={uploading} />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {photos.map((photo, idx) => (
                  <div key={photo.id} className="relative rounded-2xl overflow-hidden bg-slate-100 aspect-[3/4] group">
                    {signedUrls[photo.storage_path] ? (
                      <img src={signedUrls[photo.storage_path]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">Loading...</div>
                    )}
                    {photo.is_primary && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#FF4D78] text-white text-[10px] font-semibold">
                        Primary
                      </span>
                    )}
                    <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 bg-black/55 backdrop-blur-sm rounded-xl p-1">
                      <button type="button" onClick={() => setPrimaryPhoto(photo.id)} title="Set primary" className="p-1 text-white hover:text-amber-300">
                        <Star className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => movePhoto(idx, -1)} title="Move up" className="p-1 text-white">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => movePhoto(idx, 1)} title="Move down" className="p-1 text-white">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => removePhoto(photo)} title="Delete" className="p-1 text-rose-300 hover:text-rose-400">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Selfie Verification */}
            <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
              <div className="flex items-center gap-2">
                <ShieldCheck className={`w-5 h-5 ${profile.is_verified ? 'text-sky-500' : 'text-slate-400'}`} />
                <h2 className="font-display font-bold text-base">Selfie Verification</h2>
              </div>
              {profile.is_verified ? (
                <p className="mt-2 text-xs text-emerald-600 font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Your profile is selfie-verified!
                </p>
              ) : (
                <>
                  <p className="mt-2 text-xs text-slate-600">
                    Take a clear selfie looking directly at the camera with a natural smile. Our automated check compares it with your primary photo.
                  </p>
                  {verificationStatus?.status === 'pending' && (
                    <p className="mt-2 text-xs font-medium text-amber-600">
                      Status: Pending moderator review.
                    </p>
                  )}
                  {verificationStatus?.status === 'rejected' && (
                    <p className="mt-2 text-xs font-medium text-rose-600">
                      {verificationStatus.rejection_reason || 'Verification not approved. Please try again.'}
                    </p>
                  )}
                  <label className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer hover:bg-slate-50">
                    {verifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {verifying ? 'Verifying...' : 'Take / Upload Verification Selfie'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="user"
                      className="hidden"
                      onChange={handleSelfieVerification}
                      disabled={verifying}
                    />
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Profile Details Form */}
          <form onSubmit={handleSubmit(onSaveProfile)} className="lg:col-span-2 bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Display Name</label>
                <input {...register('display_name')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" />
                {errors.display_name && <p className="text-xs text-rose-600 mt-1">{errors.display_name.message}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Relationship Intention</label>
                <select {...register('relationship_intention')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white">
                  <option value="long_term">Long-term partner</option>
                  <option value="marriage">Marriage</option>
                  <option value="short_term">Short-term fun</option>
                  <option value="new_friends">New friends</option>
                  <option value="figuring_out">Still figuring it out</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">Bio</label>
              <textarea rows={3} {...register('bio')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" placeholder="Tell people what makes you smile..." />
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Occupation</label>
                <input {...register('occupation')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Education</label>
                <input {...register('education')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Height (cm)</label>
                <input type="number" {...register('height_cm', { valueAsNumber: true })} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm" />
              </div>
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
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
                >
                  {SUPPORTED_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">City</label>
                <select {...register('city')} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white">
                  {countryConfig.cities.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700 mb-2">
                Hobbies &amp; Vibes (Music, Art, Food, Sports...)
              </span>
              <div className="flex flex-wrap gap-2">
                {HOBBY_OPTIONS.map((hobby) => {
                  const active = selectedHobbies.includes(hobby);
                  return (
                    <button
                      key={hobby}
                      type="button"
                      onClick={() =>
                        setSelectedHobbies((prev) =>
                          active ? prev.filter((h) => h !== hobby) : [...prev, hobby]
                        )
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {hobby}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="block text-sm font-medium text-slate-700">
                  Profile Prompts / Questions ({prompts.length}/3)
                </span>
                {prompts.length < 3 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPrompts((prev) => [
                        ...prev,
                        { question: PROFILE_PROMPT_QUESTIONS[prev.length % PROFILE_PROMPT_QUESTIONS.length], answer: '' },
                      ])
                    }
                    className="text-xs font-semibold text-[#FF4D78] hover:underline"
                  >
                    + Add Question
                  </button>
                )}
              </div>
              {prompts.map((item, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={item.question}
                      onChange={(e) =>
                        setPrompts((prev) => prev.map((p, i) => (i === idx ? { ...p, question: e.target.value } : p)))
                      }
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white"
                    >
                      {PROFILE_PROMPT_QUESTIONS.map((q) => (
                        <option key={q} value={q}>{q}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setPrompts((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={200}
                    value={item.answer}
                    onChange={(e) =>
                      setPrompts((prev) => prev.map((p, i) => (i === idx ? { ...p, answer: e.target.value } : p)))
                    }
                    placeholder="Write your answer..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                  />
                </div>
              ))}
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700 mb-2">Interests</span>
              <div className="flex flex-wrap gap-2">
                {interests.map((interest) => {
                  const active = selectedInterestIds.includes(interest.id);
                  return (
                    <button
                      key={interest.id}
                      type="button"
                      onClick={() =>
                        setSelectedInterestIds((prev) =>
                          active ? prev.filter((id) => id !== interest.id) : [...prev, interest.id]
                        )
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-[#FF4D78] text-white border-[#FF4D78]'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {interest.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-full text-sm font-semibold text-white gradient-brand shadow-md shadow-[#FF4D78]/20 disabled:opacity-60 inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Changes
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
