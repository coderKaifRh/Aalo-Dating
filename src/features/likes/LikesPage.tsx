import React, { useEffect, useState } from 'react';
import { Heart, ShieldCheck, Star, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useToast } from '@/components/common/Toast';
import { fetchSignedUrls } from '@/services/mediaService';

interface IncomingLike {
  id: string;
  display_name: string;
  age: number | null;
  city: string;
  bio: string;
  is_verified: boolean;
  super_liked_me: boolean;
  photos: Array<{ storage_path: string }>;
}

export const LikesPage: React.FC = () => {
  const { notify } = useToast();
  const [likes, setLikes] = useState<IncomingLike[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .rpc('get_incoming_likes')
      .then(async ({ data, error }) => {
        if (error) {
          notify('Could not load likes', 'error', error.message);
        } else {
          const list = (data ?? []) as IncomingLike[];
          setLikes(list);
          const paths = list.flatMap((l) => l.photos.map((p) => p.storage_path));
          if (paths.length > 0) setUrls(await fetchSignedUrls('profile-photos', paths));
        }
        setLoading(false);
      });
  }, [notify]);

  const respond = async (targetId: string, direction: 'like' | 'pass') => {
    setLikes((prev) => prev.filter((l) => l.id !== targetId));
    const { data, error } = await supabase.rpc('perform_swipe', {
      p_swiped_id: targetId,
      p_direction: direction,
    });
    if (error) {
      notify('Action failed', 'error', error.message);
      return;
    }
    if (data?.matched) {
      notify("It's a Match!", 'success', 'Check your Matches or Messages tab.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Who Likes You</h1>
        <p className="text-sm text-slate-600">See every admirer for free — like back to match instantly.</p>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading incoming likes...</p>
      ) : likes.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 text-center border border-slate-100">
          <Heart className="w-10 h-10 text-rose-300 mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-700">No pending likes right now.</p>
          <p className="text-xs text-slate-500 mt-1">Activate a free Boost in Discover to get noticed faster.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {likes.map((person) => (
            <div key={person.id} className="bg-white rounded-3xl overflow-hidden border border-slate-100 shadow-sm">
              <div className="h-64 bg-slate-200 relative">
                {person.photos[0] && urls[person.photos[0].storage_path] ? (
                  <img src={urls[person.photos[0].storage_path]} alt={person.display_name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-4xl font-bold">
                    {person.display_name[0]}
                  </div>
                )}
                {person.super_liked_me && (
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-violet-600 text-white text-xs font-semibold flex items-center gap-1">
                    <Star className="w-3 h-3 fill-current" /> Super Like
                  </span>
                )}
              </div>
              <div className="p-4">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display font-bold text-lg">
                    {person.display_name}{person.age ? `, ${person.age}` : ''}
                  </h2>
                  {person.is_verified && <ShieldCheck className="w-4 h-4 text-sky-500" />}
                </div>
                <p className="text-xs text-slate-500">{person.city}</p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void respond(person.id, 'pass')}
                    className="flex-1 py-2 rounded-full border border-slate-200 text-slate-600 text-xs font-semibold inline-flex items-center justify-center gap-1 hover:bg-slate-50"
                  >
                    <X className="w-4 h-4" /> Pass
                  </button>
                  <button
                    type="button"
                    onClick={() => void respond(person.id, 'like')}
                    className="flex-1 py-2 rounded-full gradient-brand text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Heart className="w-4 h-4 fill-current" /> Like Back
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
