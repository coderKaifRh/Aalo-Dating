import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`animate-pulse rounded-xl bg-slate-200/80 ${className}`} />
);

export const DiscoveryCardSkeleton: React.FC = () => (
  <div className="w-full max-w-md mx-auto rounded-3xl overflow-hidden bg-white shadow-xl border border-slate-100">
    <Skeleton className="h-[440px] w-full rounded-none" />
    <div className="p-5 space-y-3">
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <div className="flex gap-2 pt-2">
        <Skeleton className="h-7 w-20 rounded-full" />
        <Skeleton className="h-7 w-24 rounded-full" />
      </div>
    </div>
  </div>
);
