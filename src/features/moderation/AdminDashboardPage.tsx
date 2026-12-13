import React, { useCallback, useEffect, useState } from 'react';
import { Shield, CheckCircle, XCircle, Ban, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useToast } from '@/components/common/Toast';
import { fetchSignedUrls } from '@/services/mediaService';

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

export const AdminDashboardPage: React.FC = () => {
  const { notify } = useToast();
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [verifications, setVerifications] = useState<VerifItem[]>([]);
  const [selfieUrls, setSelfieUrls] = useState<Record<string, string>>({});

  const loadQueue = useCallback(async () => {
    const [{ data: repData }, { data: verData }] = await Promise.all([
      supabase.from('reports').select('*').eq('status', 'open').order('created_at', { ascending: true }).limit(30),
      supabase.from('verification_requests').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(30),
    ]);
    setReports((repData ?? []) as ReportItem[]);
    const vList = (verData ?? []) as VerifItem[];
    setVerifications(vList);
    const paths = vList.map((v) => v.selfie_storage_path).filter(Boolean);
    if (paths.length > 0) {
      setSelfieUrls(await fetchSignedUrls('verification-selfies', paths));
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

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
      <div className="flex items-center gap-2">
        <Shield className="w-6 h-6 text-[#111827]" />
        <div>
          <h1 className="font-display text-2xl font-bold">Moderation & Safety Admin</h1>
          <p className="text-xs text-slate-500">All actions are server-authorized and recorded in audit_logs.</p>
        </div>
      </div>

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
    </div>
  );
};
