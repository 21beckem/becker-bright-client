import type { ImageStyle } from '@jellyfin-tv/core';

export const config: {
  imageStyle: ImageStyle;
  hidePosterTitles: boolean;
  playerOverlayTimeoutMilliseconds: number;
  seekSeconds: number;
  scrubStepSeconds: number;
  scrubRepeatMilliseconds: number;
  scrubAccelerationMilliseconds: number;
  scrubMaxMultiplier: number;
} = {
  imageStyle: 'thumb', // or 'portrait'
  hidePosterTitles: true,
  playerOverlayTimeoutMilliseconds: 4000,
  seekSeconds: 5,
  scrubStepSeconds: 30,
  scrubRepeatMilliseconds: 200,
  scrubAccelerationMilliseconds: 1500,
  scrubMaxMultiplier: 8,
};
