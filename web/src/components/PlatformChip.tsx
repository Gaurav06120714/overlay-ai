"use client";

import React, { useState } from 'react';
import { PLATFORMS } from '../constants/platforms';
import styles from './PlatformChip.module.css';

interface PlatformChipProps {
  platformId: string;
  size?: 'sm' | 'md' | 'lg'; // sm: 16px, md: 24px, lg: 30px
  variant?: 'default' | 'dark' | 'ghost';
  showName?: boolean;
  href?: string;
  className?: string;
}

const PX: Record<string, number> = { sm: 16, md: 24, lg: 30 };

export function PlatformChip({
  platformId,
  size = 'md',
  variant = 'default',
  showName = true,
  href,
  className = ''
}: PlatformChipProps) {
  const platform = PLATFORMS[platformId];
  // Fall back to the coloured monogram if the real logo file isn't present.
  const [logoOk, setLogoOk] = useState(true);
  if (!platform) return null;

  const px = PX[size] || 24;
  const icon = logoOk ? (
    // Real platform logo from /public/logos/<id>.svg.
     
    <img
      src={`/logos/${platformId}.svg`}
      alt={`${platform.name} logo`}
      width={px}
      height={px}
      style={{ width: px, height: px, borderRadius: 4, objectFit: 'contain', flexShrink: 0 }}
      onError={() => setLogoOk(false)}
    />
  ) : (
    <span
      className={`${styles.icon} ${styles[`icon-${size}`]} ${platform.iconClass}`}
      role="img"
      aria-label={`${platform.name} Logo`}
    >
      {platform.shortName}
    </span>
  );

  const content = (
    <>
      {icon}
      {showName && platform.name}
    </>
  );

  const chipClasses = `${styles.chip} ${styles[variant]} ${styles[`size-${size}`]} ${className}`.trim();

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={chipClasses}>
        {content}
      </a>
    );
  }

  return <span className={chipClasses}>{content}</span>;
}
