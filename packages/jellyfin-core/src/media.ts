import { createApiClient } from './apiClient';
import { JellyfinError } from './errors';
import { Platform } from './platform';
import { booleanValue, listSkippingInvalidItems, numberValue, objectOf, optional, stringValue } from './validation';

const TICKS_PER_SECOND = 10000000;
const MAXIMUM_BITRATE = 120000000;

export interface SignedInContext { serverUrl: string; accessToken: string; userId: string }
export interface Movie { id: string; title: string; year?: number; resumeSeconds: number }

export interface PlaybackSession {
  url: string;
  delivery: 'file' | 'hls';
  method: 'directPlay' | 'serverConverted';
  /** Why the server could not send the original file. Empty for direct play. */
  conversionReasons: string;
  startSeconds: number;
  reportStarted(): Promise<void>;
  reportProgress(positionSeconds: number, isPaused: boolean): Promise<void>;
  stop(positionSeconds: number): Promise<void>;
}

const movieItem = objectOf({
  Id: stringValue,
  Name: stringValue,
  ProductionYear: optional(numberValue),
  UserData: optional(objectOf({ PlaybackPositionTicks: optional(numberValue) })),
});

const mediaSource = objectOf({
  Id: stringValue,
  SupportsDirectPlay: booleanValue,
  TranscodingUrl: optional(stringValue),
});

export function createMediaServices(platform: Platform, requireSignedIn: () => SignedInContext) {
  const api = createApiClient(platform);
  const warn = (reason: string) => platform.logger.warn(reason);

  async function listMovies(searchText = ''): Promise<Movie[]> {
    const { serverUrl, accessToken, userId } = requireSignedIn();
    const query: Record<string, string> = {
      userId, IncludeItemTypes: 'Movie', Recursive: 'true', SortBy: 'SortName', Limit: '50',
    };
    if (searchText) query.SearchTerm = searchText;
    const result = await api.requestValidated(
      { method: 'GET', serverUrl, path: '/Items', query, accessToken },
      objectOf({ Items: listSkippingInvalidItems(movieItem, warn) }),
    );
    return result.Items.map((item) => ({
      id: item.Id,
      title: item.Name,
      year: item.ProductionYear,
      resumeSeconds: (item.UserData?.PlaybackPositionTicks ?? 0) / TICKS_PER_SECOND,
    }));
  }

  function deviceProfile() {
    const capabilities = platform.playbackCapabilities();
    return {
      MaxStreamingBitrate: MAXIMUM_BITRATE,
      DirectPlayProfiles: capabilities.directPlay.map((format) => ({
        Type: 'Video',
        Container: format.container,
        VideoCodec: format.videoCodecs.join(','),
        AudioCodec: format.audioCodecs.join(','),
      })),
      // Listing every playable codec lets the server copy video instead of re-encoding it.
      TranscodingProfiles: [{
        Type: 'Video', Protocol: 'hls', Container: 'mp4', Context: 'Streaming',
        VideoCodec: capabilities.streaming.videoCodecs.join(','),
        AudioCodec: capabilities.streaming.audioCodecs.join(','),
        BreakOnNonKeyFrames: true,
      }],
    };
  }

  async function prepare(
    itemId: string,
    options: { startSeconds?: number; allowDirectPlay?: boolean } = {},
  ): Promise<PlaybackSession> {
    const { serverUrl, accessToken, userId } = requireSignedIn();
    const { startSeconds = 0, allowDirectPlay = true } = options;
    const id = encodeURIComponent(itemId);
    const info = await api.requestValidated(
      {
        method: 'POST', serverUrl, accessToken, path: `/Items/${id}/PlaybackInfo`,
        body: {
          UserId: userId,
          StartTimeTicks: Math.floor(startSeconds * TICKS_PER_SECOND),
          MaxStreamingBitrate: MAXIMUM_BITRATE,
          EnableDirectPlay: allowDirectPlay,
          EnableDirectStream: true,
          EnableTranscoding: true,
          AllowVideoStreamCopy: true,
          AllowAudioStreamCopy: true,
          SubtitleStreamIndex: -1,
          DeviceProfile: deviceProfile(),
        },
      },
      objectOf({ PlaySessionId: stringValue, MediaSources: listSkippingInvalidItems(mediaSource, warn) }),
    );

    const source = info.MediaSources[0];
    const isDirect = allowDirectPlay && source?.SupportsDirectPlay === true;
    if (!source || (!isDirect && !source.TranscodingUrl)) {
      throw new JellyfinError('invalidResponse', 'The server offered no way to play this title');
    }

    const keyParameter = `ApiKey=${encodeURIComponent(accessToken)}`;
    let url: string;
    if (isDirect) {
      url = `${serverUrl}/Videos/${id}/stream?static=true&mediaSourceId=${encodeURIComponent(source.Id)}&${keyParameter}`;
    } else {
      url = serverUrl + source.TranscodingUrl;
      if (!/[?&]ApiKey=/i.test(url)) url += `&${keyParameter}`;
    }
    const reasons = /[?&]TranscodeReasons=([^&]*)/i.exec(url)?.[1] ?? '';

    const report = (path: string, positionSeconds: number, isPaused: boolean) =>
      api.requestIgnoringBody({
        method: 'POST', serverUrl, accessToken, path,
        body: {
          ItemId: itemId,
          MediaSourceId: source.Id,
          PlaySessionId: info.PlaySessionId,
          PositionTicks: Math.floor(positionSeconds * TICKS_PER_SECOND),
          IsPaused: isPaused,
          CanSeek: true,
          PlayMethod: isDirect ? 'DirectPlay' : 'Transcode',
        },
      }).catch(() => warn(`Could not report playback to ${path}`));

    return {
      url,
      delivery: isDirect ? 'file' : 'hls',
      method: isDirect ? 'directPlay' : 'serverConverted',
      conversionReasons: decodeURIComponent(reasons),
      startSeconds,
      reportStarted: () => report('/Sessions/Playing', startSeconds, false),
      reportProgress: (positionSeconds, isPaused) => report('/Sessions/Playing/Progress', positionSeconds, isPaused),
      async stop(positionSeconds) {
        await report('/Sessions/Playing/Stopped', positionSeconds, false);
        if (isDirect) return;
        await api.requestIgnoringBody({
          method: 'DELETE', serverUrl, accessToken, path: '/Videos/ActiveEncodings',
          query: { deviceId: platform.device.deviceId, playSessionId: info.PlaySessionId },
        }).catch(() => warn('Could not stop the server conversion'));
      },
    };
  }

  return { library: { listMovies }, playback: { prepare } };
}
