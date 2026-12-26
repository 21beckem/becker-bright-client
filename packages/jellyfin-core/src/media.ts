import { createApiClient } from './apiClient';
import { JellyfinError } from './errors';
import { Platform } from './platform';
import { booleanValue, listSkippingInvalidItems, numberValue, objectOf, optional, recordOf, stringValue, Validated } from './validation';

const TICKS_PER_SECOND = 10000000;
const MAXIMUM_BITRATE = 120000000;

export interface SignedInContext { serverUrl: string; accessToken: string; userId: string }
/** portrait: tall posters. thumb: landscape thumbnails. */
export type ImageStyle = 'portrait' | 'thumb';
export type LibrarySort = 'title' | 'titleDescending' | 'releaseDate' | 'dateAdded' | 'genre';
export type LibraryType = 'all' | 'movies' | 'shows' | 'collections';

export interface MediaItem {
  id: string;
  type: string;
  title: string;
  seriesTitle?: string;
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
  getPreviewFrames(): Promise<((seconds: number) => PreviewFrame) | undefined>;
  hasSubtitles: boolean;
  subtitlesEnabled: boolean;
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

export interface PreviewFrame { url: string; width: number; height: number; x: number; y: number; sheetWidth: number; sheetHeight: number }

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
  SeriesName: optional(stringValue),
  ParentIndexNumber: optional(numberValue),
  IndexNumber: optional(numberValue),
};
const baseItem = objectOf(itemFields);

const mediaSource = objectOf({
  Id: stringValue,
  SupportsDirectPlay: booleanValue,
  TranscodingUrl: optional(stringValue),
  MediaStreams: optional(listSkippingInvalidItems(objectOf({
    Type: stringValue, Index: numberValue, IsDefault: optional(booleanValue),
  }), () => undefined)),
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
      seriesTitle: item.SeriesName,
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

  async function listPage(path: string, parameters: Record<string, string>) {
    await pendingStopReport;
    const { serverUrl, accessToken, userId } = requireSignedIn();
    const result = await api.requestValidated(
      { method: 'GET', serverUrl, path, query: { userId, ...parameters }, accessToken },
      objectOf({ Items: listSkippingInvalidItems(baseItem, warn), TotalRecordCount: optional(numberValue) }),
    );
    return { items: result.Items.map((item) => toMediaItem(serverUrl, item)), total: result.TotalRecordCount };
  }

  async function listItems(path: string, parameters: Record<string, string>): Promise<MediaItem[]> {
    return (await listPage(path, parameters)).items;
  }

  async function listAllPages(parameters: Record<string, string>): Promise<MediaItem[]> {
    const items: MediaItem[] = [];
    for (let start = 0; ; start += 200) {
      const page = await listPage('/Items', { ...parameters, Limit: '200', EnableTotalRecordCount: 'true', StartIndex: String(start) });
      items.push(...page.items);
      if ((page.total !== undefined && start + 200 >= page.total) || (page.total === undefined && page.items.length < 200)) break;
    }
    return items;
  }

  const listCollectionItems = (collectionId: string) => listAllPages({
    ParentId: collectionId, Recursive: 'false', CollapseBoxSetItems: 'false',
    SortBy: 'SortName', SortOrder: 'Ascending', Fields: 'Overview,Genres', EnableUserData: 'true',
  });

  async function listCatalog(options: { type?: LibraryType; searchText?: string; sort?: LibrarySort; groupCollections?: boolean } = {}) {
    const { type = 'all', searchText = '', sort = 'title' } = options;
    const parameters: Record<string, string> = {
      IncludeItemTypes: type === 'movies' ? 'Movie' : type === 'shows' ? 'Series' : type === 'collections' ? 'BoxSet' : 'Movie,Series,MusicVideo,Video',
      Recursive: 'true', SortBy: sort === 'releaseDate' ? 'PremiereDate,SortName'
        : sort === 'dateAdded' ? 'DateCreated,SortName' : 'SortName',
      SortOrder: ['releaseDate', 'dateAdded', 'titleDescending'].includes(sort) ? 'Descending' : 'Ascending',
      Fields: 'Overview,Genres', EnableUserData: 'true', EnableTotalRecordCount: 'true', Limit: '200',
    };
    if (searchText) {
      parameters.SearchTerm = searchText;
      if (type === 'all') parameters.IncludeItemTypes += ',Episode';
    }
    const grouped = type === 'all' && options.groupCollections && !searchText;
    if (grouped) {
      parameters.IncludeItemTypes = 'Movie,Series,BoxSet';
      parameters.CollapseBoxSetItems = 'false';
    }
    let items = await listAllPages(parameters);
    if (grouped) {
      const collections = items.filter((item) => item.type === 'BoxSet');
      const collectedMovies = new Set<string>();
      // Bound concurrency for large libraries and preserve the server's global sort order.
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, collections.length) }, async () => {
        while (next < collections.length) {
          const collection = collections[next++]!;
          for (const member of await listCollectionItems(collection.id)) {
            if (member.type === 'Movie') collectedMovies.add(member.id);
          }
        }
      }));
      items = items.filter((item) => item.type !== 'Movie' || !collectedMovies.has(item.id));
    }
    if (sort === 'genre') items.sort((a, b) => (a.genres[0] ?? '\uffff').localeCompare(b.genres[0] ?? '\uffff') || a.title.localeCompare(b.title));
    return items;
  }

  const library = {
    listCatalog,
    listCollectionItems,
    listMovies: (searchText = '') => listCatalog({ type: 'movies', searchText }),
    listShows: (searchText = '') => listCatalog({ type: 'shows', searchText }),
    // The user-specific route also works on servers predating the newer resume routes.
    listContinueWatching: () => listItems(`/Users/${encodeURIComponent(requireSignedIn().userId)}/Items/Resume`, {
      IncludeItemTypes: 'Movie,Episode,MusicVideo,Video', MediaTypes: 'Video', Limit: '24', Fields: 'Overview,Genres',
    }),
    listSuggested: () => listItems('/Items/Suggestions', { type: 'Movie,Series,MusicVideo,Video', Limit: '24' }),
    listSeasons: (seriesId: string) => listItems(`/Shows/${encodeURIComponent(seriesId)}/Seasons`, { SortBy: 'IndexNumber', SortOrder: 'Ascending' }),
    listEpisodes: (seriesId: string, seasonId: string) =>
      listItems(`/Shows/${encodeURIComponent(seriesId)}/Episodes`, { seasonId, fields: 'Overview,Genres', SortBy: 'IndexNumber', SortOrder: 'Ascending' }),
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
    options: { startSeconds?: number; allowDirectPlay?: boolean; subtitlesEnabled?: boolean; subtitleStreamIndex?: number; mediaSourceId?: string } = {},
  ): Promise<PlaybackSession> {
    const { serverUrl, accessToken, userId } = requireSignedIn();
    const { startSeconds = 0, allowDirectPlay = true } = options;
    const subtitleStreamIndex = options.subtitlesEnabled && options.subtitleStreamIndex !== undefined && options.subtitleStreamIndex >= 0
      ? options.subtitleStreamIndex : undefined;
    const burnSubtitles = subtitleStreamIndex !== undefined;
    const id = encodeURIComponent(itemId);
    const info = await api.requestValidated(
      {
        method: 'POST', serverUrl, accessToken, path: `/Items/${id}/PlaybackInfo`,
        body: {
          UserId: userId,
          StartTimeTicks: Math.floor(startSeconds * TICKS_PER_SECOND),
          MaxStreamingBitrate: MAXIMUM_BITRATE,
          EnableDirectPlay: allowDirectPlay && !burnSubtitles,
          EnableDirectStream: !burnSubtitles,
          EnableTranscoding: true,
          AllowVideoStreamCopy: !burnSubtitles,
          AllowAudioStreamCopy: true,
          ...(burnSubtitles ? { SubtitleStreamIndex: subtitleStreamIndex } : {}),
          MediaSourceId: options.mediaSourceId,
          AlwaysBurnInSubtitleWhenTranscoding: burnSubtitles,
          DeviceProfile: deviceProfile(),
        },
      },
      objectOf({ PlaySessionId: stringValue, MediaSources: listSkippingInvalidItems(mediaSource, warn) }),
    );

    const source = info.MediaSources[0];
    const subtitleStreams = source?.MediaStreams?.filter((stream) => stream.Type === 'Subtitle') ?? [];
    if (options.subtitlesEnabled && options.subtitleStreamIndex === undefined && subtitleStreams.length) {
      const selected = subtitleStreams.find((stream) => stream.IsDefault) ?? subtitleStreams[0]!;
      return prepare(itemId, { ...options, subtitleStreamIndex: selected.Index, mediaSourceId: source!.Id });
    }
    const isDirect = allowDirectPlay && !burnSubtitles && source?.SupportsDirectPlay === true;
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
    // A server-generated URL can retain its default subtitle selection even when the
    // request omitted it. Rebuild these parameters from the actual UI preference.
    const [streamPath, query = ''] = url.split('?');
    const streamParameters = query.split('&').filter((parameter) => parameter
      && !['subtitlestreamindex', 'subtitlemethod'].includes(parameter.split('=')[0]!.toLowerCase()));
    if (burnSubtitles) streamParameters.push(`SubtitleStreamIndex=${subtitleStreamIndex}`, 'SubtitleMethod=Encode');
    url = `${streamPath}?${streamParameters.join('&')}`;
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
      async getPreviewFrames() {
        const data = await api.requestValidated({ method: 'GET', serverUrl, accessToken,
          path: `/Items/${id}`, query: { userId, Fields: 'Trickplay' } }, objectOf({
          Trickplay: optional(recordOf(recordOf(objectOf({ Width: numberValue, Height: numberValue,
            TileWidth: numberValue, TileHeight: numberValue, ThumbnailCount: numberValue, Interval: numberValue })))),
        }));
        const sizes = Object.values(data.Trickplay?.[source.Id] ?? {}).filter((size) =>
          [size.Width, size.Height, size.TileWidth, size.TileHeight, size.ThumbnailCount, size.Interval].every((value) => value > 0));
        const size = sizes.sort((a, b) => a.Width - b.Width)[0];
        if (!size) return undefined;
        return (seconds: number): PreviewFrame => {
          const frame = Math.min(size.ThumbnailCount - 1, Math.max(0, Math.floor(seconds * 1000 / size.Interval)));
          const perSheet = size.TileWidth * size.TileHeight;
          const cell = frame % perSheet;
          return { url: `${serverUrl}/Videos/${id}/Trickplay/${size.Width}/${Math.floor(frame / perSheet)}.jpg?mediaSourceId=${encodeURIComponent(source.Id)}&${keyParameter}`,
            width: size.Width, height: size.Height, x: (cell % size.TileWidth) * size.Width,
            y: Math.floor(cell / size.TileWidth) * size.Height,
            sheetWidth: size.TileWidth * size.Width, sheetHeight: size.TileHeight * size.Height };
        };
      },
      hasSubtitles: subtitleStreams.length > 0 || burnSubtitles,
      subtitlesEnabled: burnSubtitles,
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
