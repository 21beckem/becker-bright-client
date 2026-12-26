import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJellyfinCore, Platform, HttpRequest } from '../src';
import { listSkippingInvalidItems, stringValue } from '../src/validation';

type Reply = { status?: number; body?: unknown } | 'offline';

/** Behaves like Roku where it matters: failures are plain objects, not Errors. */
function fakePlatform(replies: Record<string, Reply>, saved = new Map<string, string>(), inspect?: (request: HttpRequest) => Reply | undefined): Platform {
  return {
    playbackCapabilities: () => ({ directPlay: [], streaming: { videoCodecs: ['h264'], audioCodecs: ['aac'] } }),
    http: {
      send(request) {
        const { url } = request;
        const path = url.replace('https://media.test', '').split('?')[0] ?? '';
        const reply = inspect?.(request) ?? replies[path] ?? 'offline';
        return {
          response: reply === 'offline'
            ? Promise.reject({ name: 'DataError', message: 'offline' })
            : Promise.resolve({ status: reply.status ?? 200, bodyText: JSON.stringify(reply.body) ?? '' }),
          abort() {},
        };
      },
    },
    storage: {
      read: async (key) => saved.get(key),
      write: async (key, value) => { saved.set(key, value); },
    },
    timers: {
      schedule(callback, delay) {
        // Polls run at once; request timeouts stay long enough never to fire.
        const timer = setTimeout(callback, delay === 3000 ? 1 : delay);
        return () => clearTimeout(timer);
      },
    },
    device: { clientName: 'Test', clientVersion: '1', deviceName: 'Fake Roku', deviceId: 'abc' },
    logger: { warn() {} },
  };
}

const goodServer: Record<string, Reply> = {
  '/System/Info/Public': { body: { Id: 's', ServerName: 'Home', Version: '12.0' } },
  '/QuickConnect/Enabled': { body: true },
  '/QuickConnect/Initiate': { body: { Secret: 'x', Code: '123456', Authenticated: false } },
  '/QuickConnect/Connect': { body: { Secret: 'x', Code: '123456', Authenticated: true } },
  '/Users/AuthenticateWithQuickConnect': { body: { AccessToken: 't', User: { Id: 'u', Name: 'Sam' } } },
};

test('connects and signs in with a code', async () => {
  const core = createJellyfinCore(fakePlatform(goodServer));
  await core.connectToServer(' media.test/ ');
  const attempt = await core.startQuickConnect();
  assert.equal(attempt.code, '123456');
  assert.equal((await attempt.approval).name, 'Sam');
  assert.equal(core.getState().status, 'signedIn');
});

test('cancel stops the attempt', async () => {
  const core = createJellyfinCore(fakePlatform(goodServer));
  await core.connectToServer('media.test');
  const attempt = await core.startQuickConnect();
  attempt.cancel();
  await assert.rejects(attempt.approval, { kind: 'cancelled' });
  assert.equal(core.getState().status, 'signedOut');
});

test('rejects a wrongly shaped response and saves nothing', async () => {
  const saved = new Map<string, string>();
  const replies = { ...goodServer, '/System/Info/Public': { body: { Id: 5 } } };
  const core = createJellyfinCore(fakePlatform(replies, saved));
  await assert.rejects(core.connectToServer('media.test'), { kind: 'invalidResponse' });
  assert.equal(saved.size, 0);
});

test('a rejected token signs out; an offline server keeps the token', async () => {
  const stored = JSON.stringify({ serverUrl: 'https://media.test', serverName: 'Home', accessToken: 't' });
  for (const [reply, status, keepsToken] of [
    [{ status: 401 }, 'signedOut', false],
    ['offline', 'serverUnreachable', true],
  ] as const) {
    const saved = new Map([['jellyfin-session', stored]]);
    const core = createJellyfinCore(fakePlatform({ '/Users/Me': reply }, saved));
    await core.restoreSession();
    assert.equal(core.getState().status, status);
    assert.equal(saved.get('jellyfin-session')?.includes('accessToken'), keepsToken);
  }
});

test('lists skip bad items', () => {
  const skipped: string[] = [];
  const validator = listSkippingInvalidItems(stringValue, (reason) => skipped.push(reason));
  assert.deepEqual(validator(['a', 2, 'b'], 'items'), ['a', 'b']);
  assert.equal(skipped.length, 1);
});

test('prefers the original file and falls back to the server stream', async () => {
  const source = { Id: 'm', SupportsDirectPlay: true, TranscodingUrl: '/videos/1/master.m3u8?TranscodeReasons=ContainerNotSupported' };
  const core = createJellyfinCore(fakePlatform({
    ...goodServer, '/Items/1/PlaybackInfo': { body: { PlaySessionId: 'p', MediaSources: [source] } },
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  assert.equal((await core.playback.prepare('1')).method, 'directPlay');
  const fallback = await core.playback.prepare('1', { allowDirectPlay: false });
  assert.equal(fallback.delivery, 'hls');
  assert.equal(fallback.conversionReasons, 'ContainerNotSupported');
  assert.match(fallback.url, /ApiKey=t$/);
});

test('subtitles are explicitly off by default and enabled streams use server rendering', async () => {
  const requests: Record<string, unknown>[] = [];
  const core = createJellyfinCore(fakePlatform(goodServer, undefined, (request) => {
    if (!request.url.includes('/PlaybackInfo')) return;
    requests.push(JSON.parse(request.body!));
    return { body: { PlaySessionId: 'p', MediaSources: [{ Id: 'source', SupportsDirectPlay: true,
      MediaStreams: [{ Type: 'Audio', Index: 0 }, { Type: 'Subtitle', Index: 3 }, { Type: 'Subtitle', Index: 5, IsDefault: true }],
      TranscodingUrl: '/Videos/1/master.m3u8?SubtitleStreamIndex=5',
    }] } };
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  const off = await core.playback.prepare('1');
  assert.equal('SubtitleStreamIndex' in requests[0]!, false);
  assert.doesNotMatch(off.url, /SubtitleStreamIndex=/i);
  assert.equal(off.subtitlesEnabled, false);
  assert.equal(off.hasSubtitles, true);
  const on = await core.playback.prepare('1', { subtitlesEnabled: true, startSeconds: 42 });
  assert.equal(requests[2]!.SubtitleStreamIndex, 5);
  assert.equal(requests[2]!.EnableDirectPlay, false);
  assert.equal(requests[2]!.EnableDirectStream, false);
  assert.equal(requests[2]!.AlwaysBurnInSubtitleWhenTranscoding, true);
  assert.equal(on.method, 'serverConverted');
  assert.equal(on.subtitlesEnabled, true);
  assert.equal(on.startSeconds, 42);
  assert.equal(new URL(on.url).searchParams.get('SubtitleStreamIndex'), '5');
  // Even a stale explicit index must be ignored when the UI has switched Off.
  const convertedOff = await core.playback.prepare('1', { allowDirectPlay: false, subtitlesEnabled: false, subtitleStreamIndex: 5 });
  assert.equal('SubtitleStreamIndex' in requests[3]!, false);
  assert.doesNotMatch(convertedOff.url, /SubtitleStreamIndex=|SubtitleMethod=/i);
  assert.equal(convertedOff.subtitlesEnabled, false);
});

test('catalog reads every server page, requests mixed types, and passes release sorting', async () => {
  const requests: URL[] = [];
  const core = createJellyfinCore(fakePlatform(goodServer, undefined, ({ url }) => {
    const parsed = new URL(url);
    if (parsed.pathname !== '/Items') return;
    requests.push(parsed);
    const start = Number(parsed.searchParams.get('StartIndex'));
    return { body: { TotalRecordCount: 201, Items: Array.from({ length: start === 0 ? 200 : 1 }, (_, index) => ({
      Id: String(start + index), Name: `Title ${start + index}`, Type: index % 2 ? 'Series' : 'Movie',
    })) } };
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  const items = await core.library.listCatalog({ sort: 'releaseDate' });
  assert.equal(items.length, 201);
  assert.deepEqual(requests.map((url) => url.searchParams.get('StartIndex')), ['0', '200']);
  assert.equal(requests[0]!.searchParams.get('SortBy'), 'PremiereDate,SortName');
  assert.equal(requests[0]!.searchParams.get('SortOrder'), 'Descending');
  assert.match(requests[0]!.searchParams.get('IncludeItemTypes')!, /Movie,Series/);
});

test('seek previews use the smallest trickplay size and crop the correct sheet and frame', async () => {
  const dimensions = { Width: 160, Height: 90, TileWidth: 2, TileHeight: 2, ThumbnailCount: 9, Interval: 10000 };
  const core = createJellyfinCore(fakePlatform({ ...goodServer,
    '/Items/1/PlaybackInfo': { body: { PlaySessionId: 'p', MediaSources: [{ Id: 'source', SupportsDirectPlay: true }] } },
    '/Items/1': { body: { Trickplay: { source: { '160': dimensions, '320': { ...dimensions, Width: 320, Height: 180 } } } } },
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  const frames = await (await core.playback.prepare('1')).getPreviewFrames();
  assert.ok(frames);
  const frame = frames(65);
  assert.match(frame.url, /Trickplay\/160\/1.jpg\?mediaSourceId=source&ApiKey=t/);
  assert.deepEqual([frame.width, frame.height, frame.x, frame.y, frame.sheetWidth, frame.sheetHeight], [160, 90, 0, 90, 320, 180]);
  assert.equal(frames(-1).x, 0);
  assert.match(frames(1000).url, /Trickplay\/160\/2.jpg/);
});

test('genre sorts the full catalog locally, with unknown genres last', async () => {
  const core = createJellyfinCore(fakePlatform({ ...goodServer, '/Items': { body: { Items: [
    { Id: '1', Name: 'Unknown', Type: 'Movie' },
    { Id: '2', Name: 'Zebra', Type: 'Series', Genres: ['Comedy'] },
    { Id: '3', Name: 'Alpha', Type: 'Movie', Genres: ['Comedy'] },
    { Id: '4', Name: 'Action', Type: 'Movie', Genres: ['Action'] },
  ] } } }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  assert.deepEqual((await core.library.listCatalog({ sort: 'genre' })).map((item) => item.id), ['4', '3', '2', '1']);
});

test('home rows use native mixed-media endpoints and preserve episode resume data', async () => {
  const requests: URL[] = [];
  const episode = { Id: 'e', Name: 'Pilot', Type: 'Episode', SeriesName: 'Show', SeriesId: 's', UserData: { PlaybackPositionTicks: 900000000 } };
  const core = createJellyfinCore(fakePlatform(goodServer, undefined, ({ url }) => {
    const parsed = new URL(url);
    if (!['/Users/u/Items/Resume', '/Items/Suggestions'].includes(parsed.pathname)) return;
    requests.push(parsed);
    return { body: { Items: [episode, { Id: 'm', Name: 'Movie', Type: 'Movie' }] } };
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  const resume = await core.library.listContinueWatching();
  await core.library.listSuggested();
  assert.equal(resume[0]!.resumeSeconds, 90);
  assert.equal(resume[0]!.seriesTitle, 'Show');
  assert.deepEqual(requests.map((url) => url.pathname), ['/Users/u/Items/Resume', '/Items/Suggestions']);
  assert.match(requests[0]!.searchParams.get('IncludeItemTypes')!, /Movie,Episode/);
  assert.match(requests[1]!.searchParams.get('type')!, /Movie,Series/);
  assert.ok(requests.every((url) => url.searchParams.get('userId') === 'u'));
});


test('Home groups movie collections across pages while retaining shows and server ordering', async () => {
  const requests: URL[] = [];
  const core = createJellyfinCore(fakePlatform(goodServer, undefined, ({ url }) => {
    const parsed = new URL(url);
    if (parsed.pathname !== '/Items') return;
    requests.push(parsed);
    if (parsed.searchParams.has('ParentId')) {
      assert.equal(parsed.searchParams.get('CollapseBoxSetItems'), 'false');
      assert.equal(parsed.searchParams.get('Recursive'), 'false');
      const start = Number(parsed.searchParams.get('StartIndex'));
      return { body: { TotalRecordCount: 201, Items: start ? [
        { Id: 'collected', Name: 'Collected movie', Type: 'Movie' },
      ] : Array.from({ length: 200 }, (_, index) => ({ Id: `show${index}`, Name: 'Show', Type: 'Series' })) } };
    }
    return { body: { Items: [
      { Id: 'collection', Name: 'A collection', Type: 'BoxSet' },
      { Id: 'collected', Name: 'Collected movie', Type: 'Movie' },
      { Id: 'standalone', Name: 'Standalone', Type: 'Movie' },
      { Id: 'show0', Name: 'Show', Type: 'Series' },
    ] } };
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  assert.deepEqual((await core.library.listCatalog({ groupCollections: true })).map((item) => item.id),
    ['collection', 'standalone', 'show0']);
  assert.equal(requests[0]!.searchParams.get('IncludeItemTypes'), 'Movie,Series,BoxSet');
  assert.deepEqual(requests.slice(1).map((url) => url.searchParams.get('StartIndex')), ['0', '200']);
  requests.length = 0;
  await core.library.listMovies();
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.searchParams.get('IncludeItemTypes'), 'Movie');
  requests.length = 0;
  await core.library.listCatalog({ searchText: 'Collected', groupCollections: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.searchParams.get('SearchTerm'), 'Collected');
});
