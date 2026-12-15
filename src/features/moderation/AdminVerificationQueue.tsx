import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Clock, Eye, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { AdminPendingVerificationItem, verificationService } from '@/services/verificationService';
import { useToast } from '@/components/common/Toast';

export const AdminVerificationQueue: React.FC = () => {
  const { notify } = useToast();
  const [items, setItems] = useState<AdminPendingVerificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mediaPreviewUrls, setMediaPreviewUrls] = useState<Record<string, { url: string; type: string }>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const loadPending = useCallback(async () => {
    setLoading(true);
    try {
      const res = await verificationService.getAdminPending();
      setItems(res.items);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPending();
    return () => {
      Object.values(mediaPreviewUrls).forEach((m) => URL.revokeObjectURL(m.url));
    };
  }, [loadPending]);

  const handleLoadPreview = async (item: AdminPendingVerificationItem) => {
    if (!item.mediaId) return;
    try {
      const url = await verificationService.fetchAdminMediaObjectUrl(item.mediaId);
      setMediaPreviewUrls((prev) => ({
        ...prev,
        [item.sessionId]: { url, type: item.mediaType || 'video/webm' },
      }));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load media preview', 'error');
    }
  };

  const handleApprove = async (sessionId: string) => {
    try {
      await verificationService.approveAdminSession(sessionId, 'Approved by safety moderator');
      notify('Verification session approved', 'success');
      await loadPending();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Approval failed', 'error');
    }
  };

  const handleReject = async (sessionId: string) => {
    const reason =
      (rejectReasons[sessionId] || '').trim() ||
      'Selfie video did not meet clarity or identity match requirements.';
    try {
      await verificationService.rejectAdminSession(sessionId, reason);
      notify('Verification session rejected', 'info');
      await loadPending();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rejection failed', 'error');
    }
  };

  return (
    <section className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-sky-500" />
          <h2 className="font-display font-bold text-lg">
            AI Selfie Verification Review Queue ({items.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void loadPending()}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading verification review queue...</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">No verification sessions awaiting manual review.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {items.map((item) => {
            const preview = mediaPreviewUrls[item.sessionId];
            return (
              <div key={item.sessionId} className="rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full">
                    <Clock className="w-3.5 h-3.5" /> {item.status}
                  </span>
                  <span className="text-slate-500">
                    {new Date(item.submittedAt).toLocaleString()}
                  </span>
                </div>

                {preview ? (
                  preview.type.startsWith('image/') ? (
                    <img
                      src={preview.url}
                      alt="Verification submission"
                      className="h-48 w-full object-cover rounded-xl bg-slate-900"
                    />
                  ) : (
                    <video
                      src={preview.url}
                      controls
                      className="h-48 w-full object-cover rounded-xl bg-slate-900"
                    />
                  )
                ) : (
                  <div className="h-40 rounded-xl bg-slate-100 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                    <span>Encrypted Biometric Media</span>
                    {item.mediaId && (
                      <button
                        type="button"
                        onClick={() => void handleLoadPreview(item)}
                        className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="w-3.5 h-3.5" /> Decrypt & Preview
                      </button>
                    )}
                  </div>
                )}

                {item.result && (
                  <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 rounded-xl p-2.5">
                    <div>
                      <span className="text-slate-500 block">Liveness</span>
                      <strong className="text-slate-900">
                        {item.result.livenessStatus}
                        {item.result.livenessScore !== null ? ` (${item.result.livenessScore.toFixed(2)})` : ''}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Face Match</span>
                      <strong className="text-slate-900">
                        {item.result.faceMatchStatus}
                        {item.result.faceMatchScore !== null ? ` (${item.result.faceMatchScore.toFixed(2)})` : ''}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Quality</span>
                      <strong className="text-slate-900">{item.result.qualityStatus}</strong>
                    </div>
                  </div>
                )}

                {item.result?.reviewReason && (
                  <p className="text-xs text-slate-600">
                    <strong>Reason:</strong> {item.result.reviewReason}
                  </p>
                )}

                <input
                  type="text"
                  placeholder="Optional rejection reason..."
                  value={rejectReasons[item.sessionId] ?? ''}
                  onChange={(e) =>
                    setRejectReasons((prev) => ({ ...prev, [item.sessionId]: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApprove(item.sessionId)}
                    className="flex-1 py-2 rounded-full bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <CheckCircle className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReject(item.sessionId)}
                    className="flex-1 py-2 rounded-full bg-rose-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
