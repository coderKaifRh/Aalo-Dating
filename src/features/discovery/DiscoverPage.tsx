import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Heart,
  MapPin,
  MessageCircle,
  RotateCcw,
  Ruler,
  ShieldCheck,
  Sparkles,
  Star,
  Briefcase,
  GraduationCap,
  X,
  Zap,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useToast } from '@/components/common/Toast';
import { DiscoveryCardSkeleton } from '@/components/common/Skeleton';
import { fetchSignedUrls } from '@/services/mediaService';
import type { DiscoveryProfileCard, SwipeDirection } from '@/types/database';
import { ReportBlockModal } from '@/features/moderation/ReportBlockModal';

export const DiscoverPage: React.FC = () => {
  const { notify } = useToast();
  const navigate = useNavigate();

  const [cards, setCards] = useState<DiscoveryProfileCard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [includeExplored, setIncludeExplored] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [expandedCard, setExpandedCard] = useState<DiscoveryProfileCard | null>(null);
  const [expandedPhotoIdx, setExpandedPhotoIdx] = useState(0);
  const [matchedModal, setMatchedModal] = useState<{
    profile: DiscoveryProfileCard;
    conversationId: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);
  const [boostActiveUntil, setBoostActiveUntil] = useState<string | null>(null);
  const isDraggingRef = useRef(false);
  const exploredHistoryRef = useRef<DiscoveryProfileCard[]>([]);

  const rememberCards = useCallback((items: DiscoveryProfileCard[]) => {
    if (items.length === 0) return;
    const map = new Map(exploredHistoryRef.current.map((c) => [c.id, c]));
    for (const item of items) {
      map.set(item.id, item);
    }
    exploredHistoryRef.current = Array.from(map.values());
  }, []);

  const loadDeck = useCallback(async (explored = includeExplored) => {
    setLoading(true);
    try {
      let list: DiscoveryProfileCard[] = [];
      const { data, error } = await supabase.rpc('get_discovery_profiles', {
        p_limit: 20,
        p_mode: 'discover',
        p_include_explored: explored,
      });

      if (error) {
        const msg = (error.message ?? '').toLowerCase();
        const isMissing3Arg =
          error.code === 'PGRST202' ||
          error.code === '42883' ||
          msg.includes('could not find the function') ||
          msg.includes('p_include_explored');

        if (!isMissing3Arg) throw error;

        // Fallback when migration 0015 has not been applied yet:
        // fetch any newly added profiles first, then append previously explored ones
        const { data: fallbackData, error: fallbackErr } = await supabase.rpc('get_discovery_profiles', {
          p_limit: 20,
          p_mode: 'discover',
        });
        if (fallbackErr) throw fallbackErr;

        const fresh = ((fallbackData ?? []) as DiscoveryProfileCard[]).map((c) => ({
          ...c,
          is_new_profile: true,
        }));
        if (explored) {
          const freshIds = new Set(fresh.map((c) => c.id));
          const previous = exploredHistoryRef.current
            .filter((c) => !freshIds.has(c.id))
            .map((c) => ({ ...c, is_new_profile: false }));
          list = [...fresh, ...previous];
        } else {
          list = fresh;
        }
      } else {
        list = (data ?? []) as DiscoveryProfileCard[];
      }

      rememberCards(list);
      setCards(list);
      setCurrentIndex(0);

      const photoPaths = list.flatMap((c) => c.photos.map((p) => p.storage_path));
      if (photoPaths.length > 0) {
        const urls = await fetchSignedUrls('profile-photos', photoPaths);
        setSignedUrls((prev) => ({ ...prev, ...urls }));
      }
    } catch (err) {
      notify('Could not load profiles', 'error', err instanceof Error ? err.message : 'Check your connection');
    } finally {
      setLoading(false);
    }
  }, [includeExplored, notify, rememberCards]);

  useEffect(() => {
    void loadDeck(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentCard = cards[currentIndex] ?? null;

  const handleStartAgain = useCallback(async () => {
    setIncludeExplored(true);
    await loadDeck(true);
    notify('Starting again!', 'success', 'New profiles appear first, followed by previously explored ones.');
  }, [loadDeck, notify]);

  const handlePrevProfile = useCallback(() => {
    setExpandedCard(null);
    setCurrentIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleNextProfile = useCallback(() => {
    setExpandedCard(null);
    setCurrentIndex((i) => Math.min(cards.length, i + 1));
  }, [cards.length]);

  const handleSwipe = useCallback(
    async (direction: SwipeDirection) => {
      if (!currentCard) return;
      const target = currentCard;
      const swipedIdx = currentIndex;
      setCards((prev) => prev.filter((_, idx) => idx !== swipedIdx));
      setExpandedCard(null);

      try {
        const { data, error } = await supabase.rpc('perform_swipe', {
          p_swiped_id: target.id,
          p_direction: direction,
        });
        if (error) throw error;

        if (data?.matched && data?.conversation_id) {
          exploredHistoryRef.current = exploredHistoryRef.current.filter((c) => c.id !== target.id);
          setMatchedModal({ profile: target, conversationId: data.conversation_id });
        } else if (direction === 'super_like') {
          notify('Super Like sent!', 'success', `${target.display_name} will be notified.`);
        }
      } catch (err) {
        // Restore card on failure
        setCards((prev) => {
          const next = [...prev];
          next.splice(swipedIdx, 0, target);
          return next;
        });
        notify('Swipe failed', 'error', err instanceof Error ? err.message : 'Try again');
      }
    },
    [currentCard, currentIndex, notify]
  );

  const handleRewind = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('rewind_last_swipe');
      if (error) throw error;
      if (!data?.rewound) {
        notify('Nothing to rewind', 'info', data?.reason || 'Swipe first to rewind');
        return;
      }
      notify('Swipe rewound!', 'success', 'Reloading discovery deck...');
      await loadDeck(includeExplored);
    } catch (err) {
      notify('Rewind failed', 'error', err instanceof Error ? err.message : 'Try again');
    }
  }, [includeExplored, loadDeck, notify]);

  const handleBoost = async () => {
    try {
      const { data, error } = await supabase.rpc('activate_boost');
      if (error) throw error;
      if (data?.activated) {
        setBoostActiveUntil(data.expires_at);
        notify('Boost Activated!', 'success', 'Your profile is prioritized for 30 minutes.');
      } else {
        notify('Boost unavailable', 'info', data?.reason || 'Cooldown active');
      }
    } catch (err) {
      notify('Boost failed', 'error', err instanceof Error ? err.message : 'Try again');
    }
  };

  // Keyboard accessibility
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (matchedModal || reportTarget) return;
      if (e.key === '[' || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        handlePrevProfile();
      } else if (e.key === ']' || (e.altKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        handleNextProfile();
      } else if (e.key === 'ArrowLeft') void handleSwipe('pass');
      else if (e.key === 'ArrowRight') void handleSwipe('like');
      else if (e.key === 'ArrowUp') void handleSwipe('super_like');
      else if (e.key.toLowerCase() === 'z') void handleRewind();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNextProfile, handlePrevProfile, handleSwipe, handleRewind, matchedModal, reportTarget]);

  const onDragStart = () => {
    isDraggingRef.current = true;
  };

  const onDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x > 80 || info.velocity.x > 400) {
      void handleSwipe('like');
    } else if (info.offset.x < -80 || info.velocity.x < -400) {
      void handleSwipe('pass');
    } else if (info.offset.y < -80 || info.velocity.y < -400) {
      void handleSwipe('super_like');
    }
    window.setTimeout(() => {
      isDraggingRef.current = false;
    }, 120);
  };

  return (
    <div className="space-y-3 md:space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-xl md:text-2xl font-bold">Discover</h1>
        <button
          type="button"
          onClick={() => void handleBoost()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-50 text-[#8B5CF6] text-xs font-semibold hover:bg-violet-100 transition-colors"
        >
          <Zap className="w-4 h-4" />
          {boostActiveUntil ? 'Boost Active' : 'Free Boost'}
        </button>
      </div>

      {loading ? (
        <DiscoveryCardSkeleton />
      ) : !currentCard ? (
        <div className="max-w-md mx-auto bg-white rounded-3xl p-10 text-center border border-slate-100 shadow-sm space-y-4">
          <Sparkles className="w-10 h-10 text-[#FF4D78] mx-auto" />
          <h2 className="font-display text-xl font-bold">All Explored!</h2>
          <p className="text-sm text-slate-600">
            You&apos;ve explored all profiles matching your current filters. Start again to revisit profiles
            — newly added profiles will always appear first.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {cards.length > 0 && (
              <button
                type="button"
                onClick={handlePrevProfile}
                className="px-5 py-2.5 rounded-full text-sm font-semibold border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/app/settings')}
              className="px-5 py-2.5 rounded-full text-sm font-semibold border border-slate-200 hover:bg-slate-50"
            >
              Open Filters
            </button>
            <button
              type="button"
              onClick={() => void handleStartAgain()}
              className="px-6 py-2.5 rounded-full text-sm font-semibold text-white gradient-brand shadow-md shadow-[#FF4D78]/25"
            >
              Start Again
            </button>
          </div>
        </div>
      ) : (
        <div className="max-w-md mx-auto">
          {/* Quick Previous / Next Navigation Bar */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handlePrevProfile}
              disabled={currentIndex <= 0}
              aria-label="Previous profile"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none shadow-sm transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>

            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <span>
                {currentIndex + 1} / {cards.length}
              </span>
              {includeExplored && currentCard.is_new_profile && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                  New
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleNextProfile}
              aria-label="Next profile"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm transition-colors"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentCard.id}
              drag
              dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
              dragElastic={0.8}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              onClick={() => {
                if (isDraggingRef.current) return;
                setExpandedPhotoIdx(0);
                setExpandedCard(currentCard);
              }}
              className="cursor-grab active:cursor-grabbing rounded-3xl overflow-hidden bg-white shadow-2xl border border-slate-100 select-none"
            >
              <div className="relative h-[clamp(230px,42dvh,380px)] md:h-[440px] bg-slate-200">
                {(() => {
                  const primaryPhoto = currentCard.photos.find((p) => p.is_primary) ?? currentCard.photos[0];
                  return primaryPhoto && signedUrls[primaryPhoto.storage_path] ? (
                    <img
                      src={signedUrls[primaryPhoto.storage_path]}
                      alt={currentCard.display_name}
                      className="w-full h-full object-cover pointer-events-none"
                    />
                  ) : (
                    <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-6xl font-bold">
                      {currentCard.display_name[0]}
                    </div>
                  );
                })()}

                {currentCard.super_liked_me && (
                  <span className="absolute top-4 left-4 px-3 py-1 rounded-full bg-violet-600 text-white text-xs font-semibold flex items-center gap-1 shadow">
                    <Star className="w-3.5 h-3.5 fill-current" /> Super Liked You
                  </span>
                )}

                {currentCard.is_boosted && (
                  <span className="absolute top-4 right-4 px-3 py-1 rounded-full bg-amber-500 text-white text-xs font-semibold flex items-center gap-1 shadow">
                    <Zap className="w-3.5 h-3.5" /> Boosted
                  </span>
                )}

                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 md:p-6 text-white">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-2xl font-bold">
                      {currentCard.display_name}
                      {currentCard.age !== null ? `, ${currentCard.age}` : ''}
                    </h2>
                    {currentCard.is_verified && <ShieldCheck className="w-5 h-5 text-sky-400" />}
                    {currentCard.is_online && (
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" title="Online now" />
                    )}
                  </div>
                  <p className="text-xs text-white/85 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {currentCard.city}
                    {currentCard.distance_km !== null ? ` • ${currentCard.distance_km} km away` : ''}
                  </p>
                </div>
              </div>

              <div className="p-4 md:p-5 space-y-2.5 md:space-y-3">
                <p className="text-sm text-slate-700 line-clamp-2">{currentCard.bio || 'No bio added yet.'}</p>
                {currentCard.prompts && currentCard.prompts[0] && (
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                    <p className="text-[11px] font-semibold text-[#8B5CF6]">{currentCard.prompts[0].question}</p>
                    <p className="text-xs text-[#202124] mt-0.5 line-clamp-2">{currentCard.prompts[0].answer}</p>
                  </div>
                )}
                {(currentCard.interests.length > 0 || (currentCard.hobbies && currentCard.hobbies.length > 0)) && (
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([...currentCard.interests, ...(currentCard.hobbies ?? [])])).slice(0, 5).map((tag) => (
                      <span
                        key={tag}
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          currentCard.shared_interests.includes(tag)
                            ? 'bg-rose-50 text-[#FF4D78] border border-rose-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Action Buttons */}
          <div className="mt-3 md:mt-5 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => void handleRewind()}
              aria-label="Rewind last swipe"
              className="w-12 h-12 rounded-full bg-white border border-slate-200 text-amber-500 flex items-center justify-center shadow-md hover:scale-105 transition-transform"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => void handleSwipe('pass')}
              aria-label="Pass"
              className="w-14 h-14 rounded-full bg-white border border-slate-200 text-slate-500 flex items-center justify-center shadow-md hover:scale-105 transition-transform"
            >
              <X className="w-7 h-7" />
            </button>
            <button
              type="button"
              onClick={() => void handleSwipe('super_like')}
              aria-label="Super Like"
              className="w-12 h-12 rounded-full bg-white border border-slate-200 text-[#8B5CF6] flex items-center justify-center shadow-md hover:scale-105 transition-transform"
            >
              <Star className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => void handleSwipe('like')}
              aria-label="Like"
              className="w-14 h-14 rounded-full gradient-brand text-white flex items-center justify-center shadow-lg shadow-[#FF4D78]/30 hover:scale-105 transition-transform"
            >
              <Heart className="w-7 h-7 fill-current" />
            </button>
          </div>
        </div>
      )}

      {/* Expanded Full Profile Modal */}
      {expandedCard && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setExpandedCard(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Full Photo Gallery */}
            <div className="relative h-96 bg-slate-200">
              {(() => {
                const orderedPhotos = [...expandedCard.photos].sort((a, b) => a.position - b.position);
                const activePhoto = orderedPhotos[expandedPhotoIdx] ?? orderedPhotos[0];
                return activePhoto && signedUrls[activePhoto.storage_path] ? (
                  <img
                    src={signedUrls[activePhoto.storage_path]}
                    alt={expandedCard.display_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full gradient-brand flex items-center justify-center text-white text-6xl font-bold">
                    {expandedCard.display_name[0]}
                  </div>
                );
              })()}

              {expandedCard.photos.length > 1 && (
                <>
                  <div className="absolute top-3 inset-x-4 flex gap-1.5">
                    {expandedCard.photos.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        aria-label={`View photo ${idx + 1}`}
                        onClick={() => setExpandedPhotoIdx(idx)}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          idx === expandedPhotoIdx ? 'bg-white' : 'bg-white/40'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() =>
                      setExpandedPhotoIdx((i) => (i - 1 + expandedCard.photos.length) % expandedCard.photos.length)
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => setExpandedPhotoIdx((i) => (i + 1) % expandedCard.photos.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}

              <button
                type="button"
                aria-label="Close profile"
                onClick={() => setExpandedCard(null)}
                className="absolute top-4 right-4 p-2 rounded-full bg-black/45 text-white hover:bg-black/65"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-2xl font-bold">
                      {expandedCard.display_name}
                      {expandedCard.age !== null ? `, ${expandedCard.age}` : ''}
                    </h2>
                    {expandedCard.is_verified && <ShieldCheck className="w-5 h-5 text-sky-500" />}
                    {expandedCard.is_online && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[10px] font-semibold">
                        Online
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {expandedCard.city}, {expandedCard.country_code}
                    {expandedCard.distance_km !== null ? ` • ${expandedCard.distance_km} km away` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReportTarget({ id: expandedCard.id, name: expandedCard.display_name })}
                  className="text-xs text-rose-600 inline-flex items-center gap-1 hover:underline shrink-0"
                >
                  <Flag className="w-3.5 h-3.5" /> Report / Block
                </button>
              </div>

              {/* Bio */}
              {expandedCard.bio && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">About</h3>
                  <p className="text-sm text-slate-700 leading-relaxed">{expandedCard.bio}</p>
                </div>
              )}

              {/* Prompts / Questions */}
              {expandedCard.prompts && expandedCard.prompts.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Prompts</h3>
                  {expandedCard.prompts.map((pr, idx) => (
                    <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                      <p className="text-xs font-semibold text-[#8B5CF6]">{pr.question}</p>
                      <p className="text-sm text-[#202124] mt-1">{pr.answer}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Basics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 rounded-2xl p-4">
                <p className="flex items-center gap-2">
                  <Heart className="w-4 h-4 text-[#FF4D78]" />
                  Looking for: <strong className="capitalize text-[#202124]">{expandedCard.relationship_intention.replace('_', ' ')}</strong>
                </p>
                {expandedCard.height_cm && (
                  <p className="flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-slate-400" /> {expandedCard.height_cm} cm
                  </p>
                )}
                {expandedCard.occupation && (
                  <p className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-slate-400" /> {expandedCard.occupation}
                  </p>
                )}
                {expandedCard.education && (
                  <p className="flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-slate-400" /> {expandedCard.education}
                  </p>
                )}
                {expandedCard.languages.length > 0 && (
                  <p className="sm:col-span-2">Languages: {expandedCard.languages.join(', ')}</p>
                )}
              </div>

              {/* Interests & Hobbies */}
              {(expandedCard.interests.length > 0 || (expandedCard.hobbies && expandedCard.hobbies.length > 0)) && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Interests &amp; Hobbies
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([...expandedCard.interests, ...(expandedCard.hobbies ?? [])])).map((tag) => (
                      <span
                        key={tag}
                        className={`px-3 py-1 rounded-full text-xs font-medium ${
                          expandedCard.shared_interests.includes(tag)
                            ? 'bg-rose-50 text-[#FF4D78] border border-rose-200'
                            : 'bg-violet-50 text-[#8B5CF6]'
                        }`}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Direct Swipe Actions inside Full Profile */}
              <div className="pt-2 flex items-center justify-center gap-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleSwipe('pass')}
                  aria-label="Pass"
                  className="w-12 h-12 rounded-full bg-white border border-slate-200 text-slate-500 flex items-center justify-center shadow-sm hover:scale-105 transition-transform"
                >
                  <X className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwipe('super_like')}
                  aria-label="Super Like"
                  className="w-12 h-12 rounded-full bg-white border border-slate-200 text-[#8B5CF6] flex items-center justify-center shadow-sm hover:scale-105 transition-transform"
                >
                  <Star className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwipe('like')}
                  aria-label="Like"
                  className="w-12 h-12 rounded-full gradient-brand text-white flex items-center justify-center shadow-md shadow-[#FF4D78]/25 hover:scale-105 transition-transform"
                >
                  <Heart className="w-6 h-6 fill-current" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Match Celebration Modal */}
      {matchedModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-8 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 rounded-full gradient-brand text-white flex items-center justify-center mx-auto">
              <Heart className="w-8 h-8 fill-current" />
            </div>
            <h2 className="font-display text-3xl font-extrabold text-[#FF4D78]">It&apos;s a Match!</h2>
            <p className="text-sm text-slate-600">
              You and <strong>{matchedModal.profile.display_name}</strong> liked each other.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const convId = matchedModal.conversationId;
                  setMatchedModal(null);
                  navigate(`/app/messages/${convId}`);
                }}
                className="w-full py-3 rounded-full text-sm font-semibold text-white gradient-brand inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" /> Send a Message
              </button>
              <button
                type="button"
                onClick={() => setMatchedModal(null)}
                className="w-full py-2.5 rounded-full text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Keep Swiping
              </button>
            </div>
          </div>
        </div>
      )}

      {reportTarget && (
        <ReportBlockModal
          targetUserId={reportTarget.id}
          targetName={reportTarget.name}
          onClose={() => setReportTarget(null)}
          onDone={() => {
            setReportTarget(null);
            setExpandedCard(null);
            setCards((prev) => prev.filter((c) => c.id !== reportTarget.id));
          }}
        />
      )}
    </div>
  );
};
