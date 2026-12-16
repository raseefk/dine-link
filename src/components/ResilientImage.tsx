import React, { useState } from 'react';
import { DINELINK_LOGO_URL } from '../data/seed';

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackIcon?: string;
}

export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
  fallbackIcon = 'restaurant',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-bistro-sand via-bistro-cream to-bistro-border/60 text-bistro-terracotta p-3 text-center ${className}`}
      >
        <span className="material-symbols-outlined text-2xl mb-1" aria-hidden="true">
          {fallbackIcon}
        </span>
        {fallbackLabel && (
          <span className="font-editorial text-xs font-bold text-bistro-ink line-clamp-2">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const DineLinkLogo: React.FC<{ className?: string }> = ({ className = 'h-7' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="inline-flex items-center gap-1.5 font-editorial text-xl font-bold tracking-tight text-bistro-ink whitespace-nowrap shrink-0">
        <span className="w-6 h-6 rounded-lg bg-bistro-terracotta text-white inline-flex items-center justify-center">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            restaurant_menu
          </span>
        </span>
        <span>DineLink</span>
      </span>
    );
  }

  return (
    <img
      src={DINELINK_LOGO_URL}
      alt="DineLink"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} w-auto shrink-0`}
    />
  );
};
