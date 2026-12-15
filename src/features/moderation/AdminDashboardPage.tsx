import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Shield,
  CheckCircle,
  XCircle,
  Ban,
  AlertTriangle,
  Search,
  Trash2,
  Eye,
  X,
  RefreshCw,
  MapPin,
  Mail,
  Briefcase,
  GraduationCap,
  Heart,
  Ruler,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { fetchSignedUrls } from '@/services/mediaService';
import { AdminVerificationQueue } from '@/features/moderation/AdminVerificationQueue';
import type { ProfilePrompt } from '@/types/database';

interface ReportItem {
  id: string;
  reporter_id: string;
  reported_user_id: string;
  category: string;
  details: string;
  status: string;
  created_at: string;
}

interface VerifItem {
  id: string;
  user_id: string;
  selfie_storage_path: string;
  pose_prompt: string;
  status: string;
  created_at: string;
}

interface AdminPhotoItem {
  id: string;
  storage_path: string;
  position: number;
  is_primary: boolean;
  moderation_status: string;
}

interface AdminProfileItem {
  id: string;
  email: string | null;
  display_name: string;
  date_of_birth: string;
  age: number | null;
  gender: string;
  interested_in: string[];
  bio: string;
  occupation: string | null;
  education: string | null;
  languages: string[];
  hobbies: string[];
  prompts: ProfilePrompt[];
  relationship_intention: string;
  height_cm: number | null;
  country_code: string;
  city: string;
  is_verified: boolean;
  verification_level: string;
  account_status: string;
  last_active_at: string;
  created_at: string;
  is_admin: boolean;
  interests: string[];
  photos: AdminPhotoItem[];
}

export const AdminDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useToast();
  const [profiles, setProfiles] = useState<AdminProfileItem[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<AdminProfileItem | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AdminProfileItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('Profile or photo inconsistency');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [verifications, setVerifications] = useState<VerifItem[]>([]);
  const [selfieUrls, setSelfieUrls] = useState<Record<string, string>>({});

  const loadQueue = useCallback(async () => {
    setLoadingProfiles(true);
    try {
      const [{ data: profData, error: profErr }, { data: repData }, { data: verData }] = await Promise.all([
        supabase.rpc('admin_list_all_profiles'),
        supabase.from('reports').select('*').eq('status', 'open').order('created_at', { ascending: true }).limit(30),
        supabase.from('verification_requests').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(30),
      ]);

      if (profErr) {
        notify('Could not load user profiles', 'error', profErr.message);
      } else {
        const list = ((profData ?? []) as AdminProfileItem[]).map((p) => ({
          ...p,
          photos: Array.isArray(p.photos) ? p.photos : [],
          prompts: Array.isArray(p.prompts) ? p.prompts : [],
          interests: Array.isArray(p.interests) ? p.interests : [],
          hobbies: Array.isArray(p.hobbies) ? p.hobbies : [],
          languages: Array.isArray(p.languages) ? p.languages : [],
        }));
        setProfiles(list);
        setSelectedProfile((prev) => (prev ? list.find((item) => item.id === prev.id) ?? null : null));

        const allPhotoPaths = list.flatMap((p) => p.photos.map((ph) => ph.storage_path)).filter(Boolean);
        if (allPhotoPaths.length > 0) {
          setPhotoUrls(await fetchSignedUrls('profile-photos', allPhotoPaths));
        } else {
          setPhotoUrls({});
        }
      }

      setReports((repData ?? []) as ReportItem[]);
      const vList = (verData ?? []) as VerifItem[];
      setVerifications(vList);
      const selfiePaths = vList.map((v) => v.selfie_storage_path).filter(Boolean);
      if (selfiePaths.length > 0) {
        setSelfieUrls(await fetchSignedUrls('verification-selfies', selfiePaths));
      } else {
        setSelfieUrls({});
      }
    } finally {
      setLoadingProfiles(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      [p.display_name, p.email ?? '', p.city, p.country_code, p.account_status, p.bio]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [profiles, searchQuery]);

  const handleDeletePhoto = async (photo: AdminPhotoItem) => {
    setBusyId(photo.id);
    try {
      const { error } = await supabase.rpc('admin_delete_photo', { p_photo_id: photo.id });
      if (error) throw error;
      await supabase.storage.from('profile-photos').remove([photo.storage_path]);
      notify('Photo deleted', 'success');
      await loadQueue();
    } catch (err) {
      notify('Could not delete photo', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProfilePermanently = async (target: AdminProfileItem) => {
    setBusyId(target.id);
    try {
      const storagePaths = target.photos.map((p) => p.storage_path).filter(Boolean);
      if (storagePaths.length > 0) {
        await supabase.storage.from('profile-photos').remove(storagePaths);
      }

      const { error } = await supabase.rpc('admin_delete_user', {
        p_target_user_id: target.id,
        p_reason: deleteReason,
      });
      if (error) throw error;

      notify('Profile permanently deleted', 'success', `${target.display_name} and all associated data removed.`);
      setConfirmDeleteUser(null);
      setSelectedProfile(null);
      await loadQueue();
    } catch (err) {
      notify('Permanent delete failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusyId(null);
    }
  };

  const moderateUser = async (targetUserId: string, actionType: 'suspend' | 'ban' | 'restrict_underage', reportId: string) => {
    const { error } = await supabase.rpc('admin_moderate_user', {
      p_target_user_id: targetUserId,
      p_action_type: actionType,
      p_reason: `Moderator action from report ${reportId}`,
    });
    if (error) {
      notify('Action failed', 'error', error.message);
      return;
    }
    await supabase.from('reports').update({ status: 'resolved' }).eq('id', reportId);
    notify(`User ${actionType}ed`, 'success');
    await loadQueue();
  };

  const dismissReport = async (reportId: string) => {
    await supabase.from('reports').update({ status: 'dismissed' }).eq('id', reportId);
    notify('Report dismissed', 'info');
    await loadQueue();
  };

  const reviewVerification = async (requestId: string, decision: 'approved' | 'rejected') => {
    const { error } = await supabase.rpc('admin_review_verification', {
      p_request_id: requestId,
      p_decision: decision,
      p_rejection_reason: decision === 'rejected' ? 'Selfie did not match pose or clarity requirements' : null,
    });
    if (error) {
      notify('Review failed', 'error', error.message);
      return;
    }
    notify(`Verification ${decision}`, 'success');
    await loadQueue();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Shield className="w-6 h-6 text-[#111827]" />
          <div>
            <h1 className="font-display text-2xl font-bold">Moderation &amp; Safety Admin</h1>
            <p className="text-xs text-slate-500">Review full user profiles, remove unwanted photos, or permanently delete inconsistent accounts.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingProfiles ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* All User Profiles Directory */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg">All User Profiles ({filteredProfiles.length})</h2>
            <p className="text-xs text-slate-500">Click any user to inspect all photos, bio, prompts, and account details.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, city, status..."
              className="w-full rounded-full border border-slate-200 pl-9 pr-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
            />
          </div>
        </div>

        {loadingProfiles ? (
          <p className="text-sm text-slate-500 py-6 text-center">Loading all profiles...</p>
        ) : filteredProfiles.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">No matching profiles found.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProfiles.map((p) => {
              const primaryPhoto = p.photos.find((ph) => ph.is_primary) ?? p.photos[0];
              const thumbUrl = primaryPhoto ? photoUrls[primaryPhoto.storage_path] : undefined;
              const isSelf = p.id === user?.id;

              return (
                <div key={p.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-white flex flex-col">
                  <div
                    className="relative h-52 bg-slate-100 cursor-pointer"
                    onClick={() => setSelectedProfile(p)}
                  >
                    {thumbUrl ? (
                      <img src={thumbUrl} alt={p.display_name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-4xl font-bold">
                        {p.display_name[0]}
                      </div>
                    )}
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize shadow-sm ${
                          p.account_status === 'active'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {p.account_status}
                      </span>
                      {p.is_admin && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#111827] text-white text-[11px] font-semibold shadow-sm">
                          Admin
                        </span>
                      )}
                    </div>
                    <span className="absolute bottom-3 right-3 px-2.5 py-0.5 rounded-full bg-black/60 text-white text-[11px] font-medium">
                      {p.photos.length} {p.photos.length === 1 ? 'photo' : 'photos'}
                    </span>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display font-bold text-base text-[#202124] truncate">
                          {p.display_name}{p.age !== null ? `, ${p.age}` : ''}
                        </h3>
                        {p.is_verified && <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                      </div>
                      {p.email && (
                        <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                          <Mail className="w-3 h-3 shrink-0" /> {p.email}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" /> {p.city}, {p.country_code} • <span className="capitalize">{p.gender}</span>
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2 pt-1">
                        {p.bio || 'No bio added.'}
                      </p>
                    </div>

                    <div className="flex gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setSelectedProfile(p)}
                        className="flex-1 py-2 rounded-full border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" /> Full Profile
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteReason('Profile or photo inconsistency');
                            setConfirmDeleteUser(p);
                          }}
                          className="py-2 px-3 rounded-full bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-semibold inline-flex items-center justify-center gap-1"
                          title="Delete profile permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* AI Verification v2 Queue */}
      <AdminVerificationQueue />

      {/* Selfie Verification Queue */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <h2 className="font-display font-bold text-lg">Pending Selfie Verifications ({verifications.length})</h2>
        {verifications.length === 0 ? (
          <p className="text-sm text-slate-500">No pending verification requests.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {verifications.map((v) => (
              <div key={v.id} className="rounded-2xl border border-slate-200 p-4 space-y-3">
                {selfieUrls[v.selfie_storage_path] ? (
                  <img src={selfieUrls[v.selfie_storage_path]} alt="Verification selfie" className="h-48 w-full object-cover rounded-xl" />
                ) : (
                  <div className="h-48 bg-slate-100 rounded-xl flex items-center justify-center text-xs text-slate-400">Private Media</div>
                )}
                <p className="text-xs text-slate-600">Prompt: {v.pose_prompt}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void reviewVerification(v.id, 'approved')}
                    className="flex-1 py-2 rounded-full bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <CheckCircle className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewVerification(v.id, 'rejected')}
                    className="flex-1 py-2 rounded-full bg-rose-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Open Reports Queue */}
      <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <h2 className="font-display font-bold text-lg">Open Safety Reports ({reports.length})</h2>
        {reports.length === 0 ? (
          <p className="text-sm text-slate-500">No open reports in queue.</p>
        ) : (
          <div className="space-y-3">
            {reports.map((r) => (
              <div key={r.id} className="rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-xs font-semibold uppercase">
                    {r.category}
                  </span>
                  <p className="mt-2 text-sm text-slate-700">{r.details}</p>
                  <p className="mt-1 text-xs text-slate-400">Target User ID: {r.reported_user_id}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void moderateUser(r.reported_user_id, 'suspend', r.id)}
                    className="px-3 py-1.5 rounded-full bg-amber-500 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" /> Suspend
                  </button>
                  <button
                    type="button"
                    onClick={() => void moderateUser(r.reported_user_id, 'ban', r.id)}
                    className="px-3 py-1.5 rounded-full bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Ban className="w-3.5 h-3.5" /> Ban
                  </button>
                  <button
                    type="button"
                    onClick={() => void dismissReport(r.id)}
                    className="px-3 py-1.5 rounded-full border border-slate-200 text-xs font-semibold"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full Profile Inspector Modal */}
      {selectedProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedProfile(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-2xl font-bold">
                    {selectedProfile.display_name}{selectedProfile.age !== null ? `, ${selectedProfile.age}` : ''}
                  </h2>
                  {selectedProfile.is_verified && <ShieldCheck className="w-5 h-5 text-sky-500" />}
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                      selectedProfile.account_status === 'active'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {selectedProfile.account_status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedProfile.email ?? 'No email'} • ID: {selectedProfile.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                aria-label="Close profile inspector"
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* All Photos with individual delete */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Photos ({selectedProfile.photos.length})
              </h3>
              {selectedProfile.photos.length === 0 ? (
                <p className="text-sm text-slate-500 bg-slate-50 rounded-2xl p-4">No photos uploaded.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {selectedProfile.photos.map((ph) => (
                    <div key={ph.id} className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                      {photoUrls[ph.storage_path] ? (
                        <img
                          src={photoUrls[ph.storage_path]}
                          alt={`${selectedProfile.display_name} photo`}
                          className="w-full h-44 object-cover"
                        />
                      ) : (
                        <div className="w-full h-44 flex items-center justify-center text-xs text-slate-400">
                          Photo unavailable
                        </div>
                      )}
                      {ph.is_primary && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-semibold">
                          Primary
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busyId === ph.id}
                        onClick={() => void handleDeletePhoto(ph)}
                        className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-semibold shadow hover:bg-rose-700 disabled:opacity-50 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Delete Photo
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Bio */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">Bio</h3>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 rounded-2xl p-4">
                {selectedProfile.bio || 'No bio added yet.'}
              </p>
            </div>

            {/* Prompts */}
            {selectedProfile.prompts.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Prompts</h3>
                {selectedProfile.prompts.map((pr, idx) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                    <p className="text-xs font-semibold text-[#8B5CF6]">{pr.question}</p>
                    <p className="text-sm text-[#202124] mt-1">{pr.answer}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Full Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 bg-slate-50 rounded-2xl p-4">
              <p className="flex items-center gap-2">
                <UserIcon className="w-4 h-4 text-slate-400" />
                Gender: <strong className="capitalize text-[#202124]">{selectedProfile.gender}</strong>
              </p>
              <p className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-[#FF4D78]" />
                Interested in: <strong className="capitalize text-[#202124]">{selectedProfile.interested_in.join(', ')}</strong>
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-slate-400" />
                Location: <strong className="text-[#202124]">{selectedProfile.city}, {selectedProfile.country_code}</strong>
              </p>
              <p className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-slate-400" />
                Looking for: <strong className="capitalize text-[#202124]">{selectedProfile.relationship_intention.replace('_', ' ')}</strong>
              </p>
              <p>DOB: <strong className="text-[#202124]">{selectedProfile.date_of_birth}</strong></p>
              <p>Verification: <strong className="capitalize text-[#202124]">{selectedProfile.verification_level}</strong></p>
              {selectedProfile.height_cm && (
                <p className="flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-slate-400" /> {selectedProfile.height_cm} cm
                </p>
              )}
              {selectedProfile.occupation && (
                <p className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-slate-400" /> {selectedProfile.occupation}
                </p>
              )}
              {selectedProfile.education && (
                <p className="flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-slate-400" /> {selectedProfile.education}
                </p>
              )}
              {selectedProfile.languages.length > 0 && (
                <p className="sm:col-span-2">Languages: <strong className="text-[#202124]">{selectedProfile.languages.join(', ')}</strong></p>
              )}
              <p>Joined: <strong className="text-[#202124]">{new Date(selectedProfile.created_at).toLocaleDateString()}</strong></p>
              <p>Last active: <strong className="text-[#202124]">{new Date(selectedProfile.last_active_at).toLocaleString()}</strong></p>
            </div>

            {/* Interests & Hobbies */}
            {(selectedProfile.interests.length > 0 || selectedProfile.hobbies.length > 0) && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Interests &amp; Hobbies
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([...selectedProfile.interests, ...selectedProfile.hobbies])).map((tag) => (
                    <span key={tag} className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                className="px-5 py-2.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              {selectedProfile.id !== user?.id && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteReason('Profile or photo inconsistency');
                    setConfirmDeleteUser(selectedProfile);
                  }}
                  className="px-5 py-2.5 rounded-full bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> Delete Full Profile Permanently
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {confirmDeleteUser && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteUser(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-rose-600">
              <Trash2 className="w-5 h-5" />
              <h3 className="font-display text-lg font-bold">Delete Profile Permanently?</h3>
            </div>
            <p className="text-sm text-slate-600">
              This will permanently delete <strong>{confirmDeleteUser.display_name}</strong> ({confirmDeleteUser.email ?? confirmDeleteUser.id}), all of their photos, matches, and messages. This cannot be undone.
            </p>
            <div>
              <label htmlFor="delete-reason" className="block text-xs font-semibold text-slate-600 mb-1">
                Reason (recorded in audit log)
              </label>
              <input
                id="delete-reason"
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteUser.id}
                onClick={() => void handleDeleteProfilePermanently(confirmDeleteUser)}
                className="px-5 py-2 rounded-full bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId === confirmDeleteUser.id ? 'Deleting...' : 'Yes, Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
