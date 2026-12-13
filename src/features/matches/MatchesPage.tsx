import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, ShieldCheck, UserX } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { fetchSignedUrls } from '@/services/mediaService';

interface MatchRow {
  id: string;
  user_a_id: string;
  user_b_id: string;
  matched_at: string;
  conversation: { id: string } | null;
  other: {
    id: string;
    display_name: string;
    city: string;
    is_verified: boolean;
    photo_path: string | null;
  };
}

export const MatchesPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useToast();
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    const load = async () => {
      const { data: matchRows, error } = await supabase
        .from('matches')
        .select('id, user_a_id, user_b_id, matched_at, conversations(id)')
        .eq('status', 'active')
        .order('matched_at', { ascending: false });

      if (error) {
        notify('Failed to load matches', 'error', error.message);
        setLoading(false);
        return;
      }

      const otherIds = (matchRows ?? []).map((m) =>
        m.user_a_id === user.id ? m.user_b_id : m.user_a_id
      );

      if (otherIds.length === 0) {
        setMatches([]);
        setLoading(false);
        return;
      }

      const [{ data: profiles }, { data: photos }] = await Promise.all([
        supabase.from('profiles').select('id, display_name, city, is_verified').in('id', otherIds),
        supabase.from('user_photos').select('user_id, storage_path, is_primary').in('user_id', otherIds),
      ]);

      const profMap = new Map((profiles ?? []).map((p) => [p.id, p]));
      const photoMap = new Map<string, string>();
      for (const ph of photos ?? []) {
        if (!photoMap.has(ph.user_id) || ph.is_primary) {
          photoMap.set(ph.user_id, ph.storage_path);
        }
      }

      const paths = Array.from(photoMap.values());
      if (paths.length > 0) setUrls(await fetchSignedUrls('profile-photos', paths));

      const assembled: MatchRow[] = (matchRows ?? []).map((m) => {
        const oid = m.user_a_id === user.id ? m.user_b_id : m.user_a_id;
        const p = profMap.get(oid);
        const convArr = m.conversations as unknown as Array<{ id: string }> | { id: string } | null;
        const conv = Array.isArray(convArr) ? convArr[0] ?? null : convArr;
        return {
          id: m.id,
          user_a_id: m.user_a_id,
          user_b_id: m.user_b_id,
          matched_at: m.matched_at,
          conversation: conv,
          other: {
            id: oid,
            display_name: p?.display_name ?? 'User',
            city: p?.city ?? '',
            is_verified: Boolean(p?.is_verified),
            photo_path: photoMap.get(oid) ?? null,
          },
        };
      });

      setMatches(assembled);
      setLoading(false);
    };
    void load();
  }, [user?.id, notify]);

  const handleUnmatch = async (matchId: string) => {
    const { error } = await supabase.rpc('unmatch_user', { p_match_id: matchId });
    if (error) {
      notify('Could not unmatch', 'error', error.message);
      return;
    }
    setMatches((prev) => prev.filter((m) => m.id !== matchId));
    notify('Unmatched', 'info');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Your Matches</h1>
        <p className="text-sm text-slate-600">Mutual connections ready for conversation or video call.</p>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading matches...</p>
      ) : matches.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 text-center border border-slate-100 text-sm text-slate-600">
          No matches yet. Keep swiping in Discover!
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {matches.map((m) => (
            <div key={m.id} className="bg-white rounded-3xl overflow-hidden border border-slate-100 shadow-sm">
              <div className="h-56 bg-slate-200">
                {m.other.photo_path && urls[m.other.photo_path] ? (
                  <img src={urls[m.other.photo_path]} alt={m.other.display_name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-4xl font-bold">
                    {m.other.display_name[0]}
                  </div>
                )}
              </div>
              <div className="p-4">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display font-bold text-lg">{m.other.display_name}</h2>
                  {m.other.is_verified && <ShieldCheck className="w-4 h-4 text-sky-500" />}
                </div>
                <p className="text-xs text-slate-500">{m.other.city}</p>
                <div className="mt-4 flex items-center gap-2">
                  {m.conversation && (
                    <Link
                      to={`/app/messages/${m.conversation.id}`}
                      className="flex-1 py-2 rounded-full gradient-brand text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4" /> Chat
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleUnmatch(m.id)}
                    title="Unmatch"
                    className="p-2 rounded-full border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200"
                  >
                    <UserX className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
