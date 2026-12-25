import type { ImageStyle } from '@jellyfin-tv/core';

export const config: {
  imageStyle: ImageStyle;
  playerOverlayTimeoutMilliseconds: number;
  seekSeconds: number;
} = {
  imageStyle: 'thumb', // or 'portrait'
  playerOverlayTimeoutMilliseconds: 4000,
  seekSeconds: 5,
};
