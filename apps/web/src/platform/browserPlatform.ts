import type { PlaybackCapabilities, Platform } from '@jellyfin-tv/core';

/** localStorage can be blocked on some devices, so fall back to memory. */
const memoryFallback = new Map<string, string>();

export function readStored(key: string): string | undefined {
  try { return localStorage.getItem(key) ?? undefined; } catch { return memoryFallback.get(key); }
}

export function writeStored(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { memoryFallback.set(key, value); }
}

function getOrCreateDeviceId(): string {
  const existing = readStored('jellyfin-device-id');
  if (existing) return existing;
  const randomBytes = crypto.getRandomValues(new Uint8Array(16));
  const deviceId = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  writeStored('jellyfin-device-id', deviceId);
  return deviceId;
}

function detectPlaybackCapabilities(): PlaybackCapabilities {
  const video = document.createElement('video');
  const canPlay = (type: string) => video.canPlayType(type) !== '';
  const canStream = (type: string) =>
    'MediaSource' in window ? MediaSource.isTypeSupported(type) : canPlay(type);
  const codecTypes = {
    video: { h264: 'avc1.640028', hevc: 'hvc1.1.6.L120.90', vp9: 'vp09.00.40.08', av1: 'av01.0.08M.08', vp8: 'vp8' },
    audio: { aac: 'mp4a.40.2', mp3: 'mp4a.69', ac3: 'ac-3', eac3: 'ec-3', opus: 'opus', flac: 'flac', vorbis: 'vorbis' },
  };
  const supported = (codecs: Record<string, string>, mimeType: string, test: (type: string) => boolean) =>
    Object.entries(codecs).filter(([, id]) => test(`${mimeType}; codecs="${id}"`)).map(([name]) => name);

  const containers = [
    { container: 'mp4,m4v', mimeType: 'video/mp4' },
    { container: 'mkv', mimeType: 'video/x-matroska' },
    { container: 'webm', mimeType: 'video/webm' },
  ];
  return {
    directPlay: containers.filter(({ mimeType }) => canPlay(mimeType)).map(({ container, mimeType }) => ({
      container,
      videoCodecs: supported(codecTypes.video, mimeType, canPlay),
      audioCodecs: supported(codecTypes.audio, mimeType, canPlay),
    })),
    streaming: {
      videoCodecs: supported(codecTypes.video, 'video/mp4', canStream),
      audioCodecs: supported(codecTypes.audio, 'video/mp4', canStream),
    },
  };
}

export function createBrowserPlatform(): Platform {
  return {
    playbackCapabilities: detectPlaybackCapabilities,
    http: {
      send({ url, method, headers, body }) {
        const abortController = new AbortController();
        return {
          response: fetch(url, { method, headers, body, signal: abortController.signal })
            .then(async (response) => ({ status: response.status, bodyText: await response.text() })),
          abort: () => abortController.abort(),
        };
      },
    },
    storage: {
      read: async (key) => readStored(key),
      write: async (key, value) => writeStored(key, value),
    },
    timers: {
      schedule(callback, delayMilliseconds) {
        const timer = window.setTimeout(callback, delayMilliseconds);
        return () => window.clearTimeout(timer);
      },
    },
    device: { clientName: 'Jellyfin TV', clientVersion: '0.1.0', deviceName: 'TV web app', deviceId: getOrCreateDeviceId() },
    logger: { warn: (message) => console.warn(message) },
  };
}
