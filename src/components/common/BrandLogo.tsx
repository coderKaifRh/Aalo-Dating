import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', showText = true }) => {
  const iconSize = size === 'sm' ? 28 : size === 'lg' ? 42 : 34;
  const textClass =
    size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-3xl' : 'text-2xl';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="aaloGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF4D78" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="12" fill="url(#aaloGrad)" />
        <path
          d="M20 9.5C20 9.5 27.5 16.2 27.5 22.3C27.5 26.5 24.1 29.8 20 29.8C15.9 29.8 12.5 26.5 12.5 22.3C12.5 16.2 20 9.5 20 9.5Z"
          fill="white"
          fillOpacity="0.95"
        />
        <circle cx="20" cy="22.5" r="3.2" fill="url(#aaloGrad)" />
      </svg>
      {showText && (
        <span className={`font-display font-extrabold tracking-tight text-[#202124] ${textClass}`}>
          Aalo
        </span>
      )}
    </span>
  );
};
