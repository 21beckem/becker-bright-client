import type { ImageStyle } from '@jellyfin-tv/core';
import type { LightConfig } from './light/types';

export const config: {
  imageStyle: ImageStyle;
  hidePosterTitles: boolean;
  splashHoldMilliseconds: number;
  splashTransitionMilliseconds: number;
  arrowScrollBehavior: 'jump' | 'smooth';
  light: LightConfig & { enabled: boolean };
  playerOverlayTimeoutMilliseconds: number;
  seekSeconds: number;
  scrubStepSeconds: number;
  scrubRepeatMilliseconds: number;
  scrubAccelerationMilliseconds: number;
  scrubMaxMultiplier: number;
} = {
  imageStyle: 'thumb', // or 'portrait'
  hidePosterTitles: true,
  splashHoldMilliseconds: 2500, // extra time after Home's grids and visible artwork settle
  splashTransitionMilliseconds: 900,
  arrowScrollBehavior: 'smooth', // 'smooth' animates scrolling caused by arrow keys
  // Lighting is configured here, never by saved Light Lab settings or a settings UI.
  light: {
    enabled: false, // rays, flare, and reactive lighting only; appearance/splash stay the same
    fpsCap: 30, // 15, 24, 30, 45, 60, or 0 (display refresh rate)
    renderScale: 0.3, // 0.35 for weaker devices; 1 for full viewport resolution
    translucent: 'both', // 'both', 'tint', or 'dim-blur'
    softness: 0.65, // 0–1
    intensity: 1,
    flare: true,
    motion: true, // false renders still frames; reduced motion also stops animation
    followFocus: true,
  },
  playerOverlayTimeoutMilliseconds: 4000,
  seekSeconds: 5,
  scrubStepSeconds: 30,
  scrubRepeatMilliseconds: 200,
  scrubAccelerationMilliseconds: 1500,
  scrubMaxMultiplier: 8,
};
