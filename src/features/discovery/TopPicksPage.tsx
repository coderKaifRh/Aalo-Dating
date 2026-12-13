import React, { useEffect, useState } from 'react';
import { Heart, ShieldCheck, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useToast } from '@/components/common/Toast';
import { fetchSignedUrls } from '@/services/mediaService';
import type { DiscoveryProfileCard } from '@/types/database';

export const TopPicksPage: React.FC = () => {
  const { notify } = useToast();
  const [picks, setPicks] = useState<DiscoveryProfileCard[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .rpc('get_discovery_profiles', { p_limit: 12, p_mode: 'top_picks' })
      .then(async ({ data, error }) => {
        if (error) notify('Failed to load Top Picks', 'error', error.message);
        else {
          const list = (data ?? []) as DiscoveryProfileCard[];
          setPicks(list);
          const paths = list.flatMap((p) => p.photos.map((ph) => ph.storage_path));
          if (paths.length > 0) setUrls(await fetchSignedUrls('profile-photos', paths));
        }
        setLoading(false);
      });
  }, [notify]);

  const likePick = async (id: string) => {
    setPicks((prev) => prev.filter((p) => p.id !== id));
    const { data, error } = await supabase.rpc('perform_swipe', {
      p_swiped_id: id,
      p_direction: 'like',
    });
    if (error) notify('Like failed', 'error', error.message);
    else if (data?.matched) notify("It's a Match!", 'success');
    else notify('Like sent!', 'success');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-[#FF4D78]" /> Top Picks
        </h1>
        <p className="text-sm text-slate-600">
          Ranked by shared interests, relationship goals, profile completeness, and recent activity.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Finding your top picks...</p>
      ) : picks.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 text-center border border-slate-100 text-sm text-slate-600">
          No top picks available right now. Check back soon or adjust your filters.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {picks.map((pick) => (
            <div key={pick.id} className="bg-white rounded-3xl overflow-hidden border border-slate-100 shadow-sm flex flex-col">
              <div className="h-64 bg-slate-200 relative">
                {pick.photos[0] && urls[pick.photos[0].storage_path] ? (
                  <img src={urls[pick.photos[0].storage_path]} alt={pick.display_name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-4xl font-bold">
                    {pick.display_name[0]}
                  </div>
                )}
                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-white/90 text-[#FF4D78] text-xs font-bold">
                  {Math.round(pick.compatibility_score)} pts
                </span>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-display font-bold text-lg">
                      {pick.display_name}{pick.age ? `, ${pick.age}` : ''}
                    </h2>
                    {pick.is_verified && <ShieldCheck className="w-4 h-4 text-sky-500" />}
                  </div>
                  <p className="text-xs text-slate-500">{pick.city}</p>
                  {pick.shared_interests.length > 0 && (
                    <p className="mt-2 text-xs text-[#FF4D78] font-medium">
                      Shared: {pick.shared_interests.join(', ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void likePick(pick.id)}
                  className="mt-4 w-full py-2.5 rounded-full gradient-brand text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Heart className="w-4 h-4 fill-current" /> Like
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
