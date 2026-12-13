import React, { useState } from 'react';
import { ShieldAlert, Ban } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { reportSchema } from '@/lib/validation/schemas';

interface ReportBlockModalProps {
  targetUserId: string;
  targetName: string;
  reportedMessageId?: string;
  onClose: () => void;
  onDone: () => void;
}

export const ReportBlockModal: React.FC<ReportBlockModalProps> = ({
  targetUserId,
  targetName,
  reportedMessageId,
  onClose,
  onDone,
}) => {
  const { user } = useAuth();
  const { notify } = useToast();
  const [category, setCategory] = useState('harassment');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    const parsed = reportSchema.safeParse({ category, details });
    if (!parsed.success) {
      notify('Invalid report', 'error', parsed.error.issues[0]?.message);
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('reports').insert({
        reporter_id: user.id,
        reported_user_id: targetUserId,
        reported_message_id: reportedMessageId ?? null,
        category: parsed.data.category,
        details: parsed.data.details,
      });
      if (error) throw error;

      if (alsoBlock) {
        await supabase.rpc('block_user', { p_blocked_id: targetUserId, p_reason: parsed.data.category });
      }
      notify('Report submitted', 'success', alsoBlock ? `${targetName} has been blocked.` : undefined);
      onDone();
    } catch (err) {
      notify('Report failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBlockOnly = async () => {
    setSubmitting(true);
    try {
      const { error } = await supabase.rpc('block_user', {
        p_blocked_id: targetUserId,
        p_reason: 'User blocked',
      });
      if (error) throw error;
      notify(`${targetName} blocked`, 'info');
      onDone();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-rose-600">
          <ShieldAlert className="w-5 h-5" />
          <h2 className="font-display text-lg font-bold">Report or Block {targetName}</h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600">Reason</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="harassment">Harassment or abusive behavior</option>
              <option value="fake_profile">Fake profile / impersonation</option>
              <option value="spam_scam">Spam or financial scam</option>
              <option value="inappropriate_content">Inappropriate content</option>
              <option value="underage_concern">Underage user concern (under 18)</option>
              <option value="offline_safety">Offline safety concern</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Details</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Describe what happened..."
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} />
            Also block {targetName} immediately
          </label>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-full bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
            >
              Submit Report
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleBlockOnly()}
              className="px-4 py-2.5 rounded-full border border-slate-200 text-xs font-semibold inline-flex items-center gap-1 hover:bg-slate-50"
            >
              <Ban className="w-3.5 h-3.5" /> Block Only
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
