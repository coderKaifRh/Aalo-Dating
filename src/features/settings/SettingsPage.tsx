import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Globe, ShieldAlert, ShieldCheck, Sliders, Trash2, EyeOff, Volume2 } from 'lucide-react';
import { SelfieVerificationFlow } from '@/features/verification/SelfieVerificationFlow';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { deleteCurrentAccount } from '@/services/accountService';
import { isSoundEnabled, playNotificationSound, setSoundEnabled } from '@/services/notificationSound';
import {
  getActivePushSubscription,
  isPushSupported,
  isVapidConfigured,
  subscribeToPush,
  unsubscribeFromPush,
} from '@/services/pushService';
import { ALL_CITIES } from '@/lib/config/regions';
import type { DiscoveryLocation, Gender, UserPreferences, UserPrivacySettings } from '@/types/database';

export const SettingsPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [privacy, setPrivacy] = useState<UserPrivacySettings | null>(null);
  const [location, setLocation] = useState<DiscoveryLocation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    void getActivePushSubscription().then((sub) => setPushSubscribed(Boolean(sub)));
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    Promise.all([
      supabase.from('user_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('user_privacy_settings').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('discovery_locations').select('*').eq('user_id', user.id).maybeSingle(),
    ]).then(([pRes, privRes, locRes]) => {
      if (pRes.data) setPrefs(pRes.data as UserPreferences);
      if (privRes.data) setPrivacy(privRes.data as UserPrivacySettings);
      if (locRes.data) setLocation(locRes.data as DiscoveryLocation);
    });
  }, [user?.id]);

  const savePrefs = async (next: UserPreferences) => {
    setPrefs(next);
    const { error } = await supabase.from('user_preferences').upsert(next);
    if (!error && user?.id) {
      await supabase.from('profiles').update({ interested_in: next.interested_in }).eq('id', user.id);
    }
    if (error) notify('Failed to save filters', 'error', error.message);
    else notify('Discovery filters updated', 'success');
  };

  const toggleInterestedIn = (g: Gender) => {
    if (!prefs) return;
    const exists = prefs.interested_in.includes(g);
    const nextList = exists ? prefs.interested_in.filter((x) => x !== g) : [...prefs.interested_in, g];
    if (nextList.length === 0) return;
    setPrefs({ ...prefs, interested_in: nextList });
  };

  const savePrivacy = async (next: UserPrivacySettings) => {
    setPrivacy(next);
    const { error } = await supabase.from('user_privacy_settings').upsert(next);
    if (error) notify('Failed to save privacy settings', 'error', error.message);
    else notify('Privacy settings updated', 'success');
  };

  const savePassportCity = async (cityName: string) => {
    if (!user?.id) return;
    const cityObj = ALL_CITIES.find((c) => c.name === cityName);
    if (!cityObj) return;
    const next: DiscoveryLocation = {
      user_id: user.id,
      mode: 'passport',
      city: cityObj.name,
      country_code: cityObj.countryCode,
      lat_fuzzy: cityObj.latFuzzy,
      lng_fuzzy: cityObj.lngFuzzy,
      updated_at: new Date().toISOString(),
    };
    setLocation(next);
    const { error } = await supabase.from('discovery_locations').upsert(next);
    if (error) notify('Passport update failed', 'error', error.message);
    else notify(`Passport set to ${cityObj.name}`, 'success');
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteCurrentAccount('User initiated deletion from settings');
      try {
        await signOut();
      } catch {
        await supabase.auth.signOut({ scope: 'local' });
      }
      notify('Account deleted', 'info');
      navigate('/');
    } catch (err) {
      notify('Deletion failed', 'error', err instanceof Error ? err.message : 'Please re-authenticate and try again');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold">Settings & Controls</h1>
        <p className="text-sm text-slate-600">All filters, Passport, and privacy controls are free.</p>
      </div>

      {/* Identity & Selfie Verification */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-sky-500" />
          <h2 className="font-display font-bold text-lg">Identity & Selfie Verification</h2>
        </div>
        <SelfieVerificationFlow />
      </section>

      {/* Discovery Filters */}
      {prefs && (
        <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#FF4D78]" />
            <h2 className="font-display font-bold text-lg">Discovery Filters</h2>
          </div>
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-2">Show me</span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'woman', label: 'Women' },
                  { id: 'man', label: 'Men' },
                  { id: 'non_binary', label: 'Non-binary' },
                  { id: 'other', label: 'Other' },
                ] as const
              ).map((opt) => {
                const active = prefs.interested_in.includes(opt.id);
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
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600">Min Age ({prefs.min_age})</label>
              <input
                type="range"
                min={18}
                max={prefs.max_age}
                value={prefs.min_age}
                onChange={(e) => setPrefs({ ...prefs, min_age: Number(e.target.value) })}
                className="w-full accent-[#FF4D78]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Max Age ({prefs.max_age})</label>
              <input
                type="range"
                min={prefs.min_age}
                max={99}
                value={prefs.max_age}
                onChange={(e) => setPrefs({ ...prefs, max_age: Number(e.target.value) })}
                className="w-full accent-[#FF4D78]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Max Distance ({prefs.max_distance_km} km)</label>
              <input
                type="range"
                min={5}
                max={500}
                value={prefs.max_distance_km}
                onChange={(e) => setPrefs({ ...prefs, max_distance_km: Number(e.target.value) })}
                className="w-full accent-[#FF4D78]"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={prefs.only_recently_active}
              onChange={(e) => setPrefs({ ...prefs, only_recently_active: e.target.checked })}
            />
            Show only recently active users (last 7 days)
          </label>
          <button
            type="button"
            onClick={() => void savePrefs(prefs)}
            className="px-5 py-2 rounded-full text-xs font-semibold text-white gradient-brand"
          >
            Save Filters
          </button>
        </section>
      )}

      {/* Passport */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="w-5 h-5 text-[#8B5CF6]" />
          <h2 className="font-display font-bold text-lg">Passport Location</h2>
        </div>
        <p className="text-xs text-slate-600">
          Switch your discovery city anywhere in Bangladesh or internationally without exposing your actual location.
        </p>
        <select
          value={location?.city || 'Dhaka'}
          onChange={(e) => void savePassportCity(e.target.value)}
          className="w-full sm:w-72 rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
        >
          {ALL_CITIES.map((c) => (
            <option key={`${c.countryCode}-${c.name}`} value={c.name}>
              {c.name}, {c.countryCode}
            </option>
          ))}
        </select>
      </section>

      {/* Privacy Controls */}
      {privacy && (
        <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <EyeOff className="w-5 h-5 text-[#FF4D78]" />
            <h2 className="font-display font-bold text-lg">Privacy & Visibility</h2>
          </div>
          <p className="text-xs text-slate-500">
            Incognito Mode hides your profile from general discovery; only people you already Liked or Super Liked can see you.
          </p>
          {(
            [
              ['incognito_mode', 'Incognito Mode'],
              ['hide_age', 'Hide my age on profile cards'],
              ['hide_distance', 'Hide my distance on profile cards'],
              ['show_online_status', 'Show online status'],
              ['read_receipts_enabled', 'Send read receipts in chat'],
              ['notify_likes', 'Notify me on new likes'],
              ['notify_matches', 'Notify me on new matches'],
              ['notify_messages', 'Notify me on new messages'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between py-1.5 text-sm text-slate-700 cursor-pointer">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={privacy[key]}
                onChange={(e) => void savePrivacy({ ...privacy, [key]: e.target.checked })}
                className="w-4 h-4 accent-[#FF4D78]"
              />
            </label>
          ))}
        </section>
      )}

      {/* Sound & Phone Push Notifications */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <BellRing className="w-5 h-5 text-[#FF4D78]" />
          <h2 className="font-display font-bold text-lg">Phone Sound &amp; Push Alerts</h2>
        </div>

        <div className="flex items-center justify-between py-1 text-sm text-slate-700">
          <div>
            <p className="font-medium text-[#202124]">In-App Notification Sound</p>
            <p className="text-xs text-slate-500">Plays a chime when a new like, match, or message arrives while open.</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => playNotificationSound(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Volume2 className="w-3.5 h-3.5" /> Test
            </button>
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => {
                const next = e.target.checked;
                setSoundOn(next);
                setSoundEnabled(next);
                if (next) playNotificationSound(true);
              }}
              aria-label="Toggle in-app notification sound"
              className="w-4 h-4 accent-[#FF4D78]"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#202124]">Background Phone Push Notifications</p>
            <p className="text-xs text-slate-500">
              Receive native phone notifications with sound even when the browser or app is closed.
            </p>
            {pushError && <p className="text-xs text-rose-600 mt-1">{pushError}</p>}
          </div>
          {!isPushSupported() ? (
            <span className="text-xs text-slate-400">Not supported on this browser</span>
          ) : !isVapidConfigured() ? (
            <span className="text-xs text-amber-600 font-medium">Push key not configured</span>
          ) : (
            <button
              type="button"
              disabled={pushBusy}
              onClick={async () => {
                if (!user?.id) return;
                setPushBusy(true);
                setPushError(null);
                try {
                  if (pushSubscribed) {
                    await unsubscribeFromPush(user.id);
                    setPushSubscribed(false);
                  } else {
                    await subscribeToPush(user.id);
                    setPushSubscribed(true);
                  }
                } catch (err) {
                  setPushError(err instanceof Error ? err.message : 'Push setup failed');
                } finally {
                  setPushBusy(false);
                }
              }}
              className={`px-4 py-2 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                pushSubscribed
                  ? 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'gradient-brand text-white shadow-sm'
              }`}
            >
              {pushBusy ? 'Updating...' : pushSubscribed ? 'Disable Push' : 'Enable Push'}
            </button>
          )}
        </div>
      </section>

      {/* Danger Zone */}
      <section className="bg-white rounded-3xl p-6 border border-rose-200 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-rose-600">
          <ShieldAlert className="w-5 h-5" />
          <h2 className="font-display font-bold text-lg">Delete Account</h2>
        </div>
        <p className="text-xs text-slate-600">
          Permanently delete your account, profile, photos, matches, and messages. This action cannot be undone.
        </p>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-rose-300 text-rose-600 text-xs font-semibold hover:bg-rose-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete My Account
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteAccount()}
              className="px-4 py-2 rounded-full bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-60"
            >
              {deleting ? 'Deleting...' : 'Confirm Permanent Deletion'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
