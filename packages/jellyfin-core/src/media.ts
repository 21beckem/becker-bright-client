import { createApiClient } from './apiClient';
import { JellyfinError } from './errors';
import { Platform } from './platform';
import { booleanValue, listSkippingInvalidItems, numberValue, objectOf, optional, stringValue, Validated } from './validation';

const TICKS_PER_SECOND = 10000000;
const MAXIMUM_BITRATE = 120000000;

export interface SignedInContext { serverUrl: string; accessToken: string; userId: string }
/** portrait: tall posters. thumb: landscape thumbnails. */
export type ImageStyle = 'portrait' | 'thumb';

export interface MediaItem {
  id: string;
  type: string;
  title: string;
  year?: number;
  overview?: string;
  runtimeMinutes?: number;
  officialRating?: string;
  genres: string[];
  imageUrl?: string;
  resumeSeconds: number;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
}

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
  /** What the server is really converting. Undefined until it reports. */
  getConversionStatus(): Promise<{ isVideoOriginal: boolean; isAudioOriginal: boolean } | undefined>;
}

const itemFields = {
  Id: stringValue,
  Name: stringValue,
  Type: stringValue,
  ProductionYear: optional(numberValue),
  Overview: optional(stringValue),
  RunTimeTicks: optional(numberValue),
  OfficialRating: optional(stringValue),
  Genres: optional(listSkippingInvalidItems(stringValue, () => undefined)),
  ImageTags: optional(objectOf({ Primary: optional(stringValue), Thumb: optional(stringValue) })),
  BackdropImageTags: optional(listSkippingInvalidItems(stringValue, () => undefined)),
  ParentThumbItemId: optional(stringValue),
  ParentThumbImageTag: optional(stringValue),
  ParentBackdropItemId: optional(stringValue),
  ParentBackdropImageTags: optional(listSkippingInvalidItems(stringValue, () => undefined)),
  UserData: optional(objectOf({ PlaybackPositionTicks: optional(numberValue) })),
  SeriesId: optional(stringValue),
  ParentIndexNumber: optional(numberValue),
  IndexNumber: optional(numberValue),
};
const baseItem = objectOf(itemFields);

const mediaSource = objectOf({
  Id: stringValue,
  SupportsDirectPlay: booleanValue,
  TranscodingUrl: optional(stringValue),
});

export function createMediaServices(platform: Platform, requireSignedIn: () => SignedInContext, imageStyle: ImageStyle) {
  const api = createApiClient(platform);
  const warn = (reason: string) => platform.logger.warn(reason);

  // The last "stopped" report. Item requests wait for it so resume positions are fresh.
  let pendingStopReport: Promise<unknown> = Promise.resolve();

  function chooseImageUrl(serverUrl: string, item: Validated<typeof baseItem>): string | undefined {
    const image = (itemId: string | undefined, kind: string, tag: string | undefined) =>
      itemId && tag
        ? `${serverUrl}/Items/${encodeURIComponent(itemId)}/Images/${kind}?fillWidth=${imageStyle === 'thumb' ? 480 : 300}&quality=90&tag=${encodeURIComponent(tag)}`
        : undefined;
    const primary = image(item.Id, 'Primary', item.ImageTags?.Primary);
    // An episode's primary image is already a landscape still.
    if (imageStyle === 'portrait' || item.Type === 'Episode') return primary;
    return image(item.Id, 'Thumb', item.ImageTags?.Thumb)
      ?? image(item.Id, 'Backdrop/0', item.BackdropImageTags?.[0])
      ?? image(item.ParentThumbItemId, 'Thumb', item.ParentThumbImageTag)
      ?? image(item.ParentBackdropItemId, 'Backdrop/0', item.ParentBackdropImageTags?.[0])
      ?? primary;
  }

  function toMediaItem(serverUrl: string, item: Validated<typeof baseItem>): MediaItem {
    return {
      id: item.Id,
      type: item.Type,
      title: item.Name,
      year: item.ProductionYear,
      overview: item.Overview,
      runtimeMinutes: item.RunTimeTicks ? Math.round(item.RunTimeTicks / TICKS_PER_SECOND / 60) : undefined,
      officialRating: item.OfficialRating,
      genres: item.Genres ?? [],
      imageUrl: chooseImageUrl(serverUrl, item),
      resumeSeconds: (item.UserData?.PlaybackPositionTicks ?? 0) / TICKS_PER_SECOND,
      seriesId: item.SeriesId,
      seasonNumber: item.ParentIndexNumber,
      episodeNumber: item.IndexNumber,
    };
  }

  async function listItems(path: string, parameters: Record<string, string>): Promise<MediaItem[]> {
    await pendingStopReport;
    const { serverUrl, accessToken, userId } = requireSignedIn();
    const result = await api.requestValidated(
      { method: 'GET', serverUrl, path, query: { userId, ...parameters }, accessToken },
      objectOf({ Items: listSkippingInvalidItems(baseItem, warn) }),
    );
    return result.Items.map((item) => toMediaItem(serverUrl, item));
  }

  function listByType(itemType: 'Movie' | 'Series', searchText: string) {
    const parameters: Record<string, string> = {
      IncludeItemTypes: itemType, Recursive: 'true', SortBy: 'SortName', Limit: '100',
    };
    if (searchText) parameters.SearchTerm = searchText;
    return listItems('/Items', parameters);
  }

  const library = {
    listMovies: (searchText = '') => listByType('Movie', searchText),
    listShows: (searchText = '') => listByType('Series', searchText),
    listSeasons: (seriesId: string) => listItems(`/Shows/${encodeURIComponent(seriesId)}/Seasons`, {}),
    listEpisodes: (seriesId: string, seasonId: string) =>
      listItems(`/Shows/${encodeURIComponent(seriesId)}/Episodes`, { seasonId, fields: 'Overview' }),
    async getItemDetails(itemId: string): Promise<MediaItem> {
      await pendingStopReport;
      const { serverUrl, accessToken, userId } = requireSignedIn();
      const item = await api.requestValidated(
        { method: 'GET', serverUrl, path: `/Items/${encodeURIComponent(itemId)}`, query: { userId }, accessToken },
        baseItem,
      );
      return toMediaItem(serverUrl, item);
    },
  };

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
      async getConversionStatus() {
        const sessions = await api.requestValidated(
          { method: 'GET', serverUrl, accessToken, path: '/Sessions', query: { deviceId: platform.device.deviceId } },
          listSkippingInvalidItems(objectOf({
            TranscodingInfo: optional(objectOf({ IsVideoDirect: booleanValue, IsAudioDirect: booleanValue })),
          }), warn),
        );
        const info = sessions.find((session) => session.TranscodingInfo)?.TranscodingInfo;
        return info && { isVideoOriginal: info.IsVideoDirect, isAudioOriginal: info.IsAudioDirect };
      },
      async stop(positionSeconds) {
        const stopReport = report('/Sessions/Playing/Stopped', positionSeconds, false);
        pendingStopReport = stopReport;
        await stopReport;
        if (isDirect) return;
        await api.requestIgnoringBody({
          method: 'DELETE', serverUrl, accessToken, path: '/Videos/ActiveEncodings',
          query: { deviceId: platform.device.deviceId, playSessionId: info.PlaySessionId },
        }).catch(() => warn('Could not stop the server conversion'));
      },
    };
  }

  return { library, playback: { prepare } };
}
