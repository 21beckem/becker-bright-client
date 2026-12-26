import { expect, type Page } from '@playwright/test';

export const movie = { Id: 'm', Name: 'Blue movie', Type: 'Movie', Genres: ['Drama'], Overview: 'A movie overview.' };
export const show = { Id: 's', Name: 'Green show', Type: 'Series', Genres: ['Comedy'], Overview: 'The overall show overview.', ImageTags: { Thumb: 'show-art' } };
export const episode = (id: string, season: number, number: number) => ({
  Id: id, Name: `Episode ${id}`, Type: 'Episode', SeriesId: 's', SeriesName: 'Green show',
  ParentIndexNumber: season, IndexNumber: number, Overview: `Overview of ${id}.`,
});

export async function signIn(page: Page, options: {
  largeLibrary?: boolean; convertedPlayback?: boolean; catalogSize?: number;
  lightEnabled?: boolean; splashHoldMilliseconds?: number; splashTransitionMilliseconds?: number;
  beforeNavigate?(): Promise<void>;
} = {}) {
  // Keep regressions deterministic without changing the owner's local configuration.
  await page.route('**/src/config.ts', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const overrides = {
      enabled: options.lightEnabled ?? true,
      splashHoldMilliseconds: options.splashHoldMilliseconds ?? 0,
      splashTransitionMilliseconds: options.splashTransitionMilliseconds ?? 0,
      arrowScrollBehavior: 'jump',
    };
    for (const [key, value] of Object.entries(overrides)) {
      body = body.replace(new RegExp(`(\\b${key}:\\s*)(?:true|false|[0-9.]+|["'][^"']*["'])`), (_match, prefix) => prefix + JSON.stringify(value));
    }
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    localStorage.setItem('jellyfin-session', JSON.stringify({ serverUrl: 'https://media.test', serverName: 'Test server', accessToken: 'test-token' }));
    // Control loading events without fetching or playing an actual media file.
    let paused = true;
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { get: () => paused });
    HTMLMediaElement.prototype.play = function () { paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { paused = true; this.dispatchEvent(new Event('pause')); };
  });
  await page.route('https://media.test/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/Trickplay/')) return route.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#456"/></svg>' });
    if (url.pathname.includes('/Images/')) return route.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#315646"/></svg>' });
    let body: unknown = {};
    if (url.pathname === '/Users/Me') body = { Id: 'u', Name: 'Viewer' };
    else if (url.pathname === '/Users/u/Items/Resume') body = { Items: [{ ...movie, UserData: { PlaybackPositionTicks: 100000000 } }, episode('a', 1, 1),
      ...(options.largeLibrary ? Array.from({ length: 12 }, (_, index) => ({ ...movie, Id: `resume${index}` })) : [])] };
    else if (url.pathname === '/Items/Resume') return route.fulfill({ status: 404 });
    else if (url.pathname === '/Items/Suggestions') body = { Items: [movie, show,
      ...(options.largeLibrary ? Array.from({ length: 12 }, (_, index) => ({ ...movie, Id: `suggestion${index}` })) : [])] };
    else if (url.pathname === '/Items') {
      const types = url.searchParams.get('IncludeItemTypes') ?? '';
      const search = url.searchParams.get('SearchTerm')?.toLowerCase() ?? '';
      const items = [movie, show,
        ...(options.largeLibrary ? Array.from({ length: options.catalogSize ?? 24 }, (_, index) => ({ ...movie, Id: `movie${index}` })) : [])]
        .filter((item) => types.split(',').includes(item.Type) && item.Name.toLowerCase().includes(search));
      if (url.searchParams.get('SortOrder') === 'Descending') items.reverse();
      const start = Number(url.searchParams.get('StartIndex') ?? 0);
      const limit = Number(url.searchParams.get('Limit') ?? items.length);
      body = { Items: items.slice(start, start + limit), TotalRecordCount: items.length };
    } else if (url.pathname === '/Items/s') body = show;
    else if (url.pathname === '/Items/m') body = { ...movie, Trickplay: { source: { '160': {
      Width: 160, Height: 90, TileWidth: 2, TileHeight: 2, ThumbnailCount: 1000, Interval: 10000,
    } } } };
    else if (url.pathname === '/Shows/s/Seasons') body = { Items: [1, 2].map((number) => ({ Id: `season${number}`, Name: `Season ${number}`, Type: 'Season' })) };
    else if (url.pathname === '/Shows/s/Episodes') body = { Items: url.searchParams.get('seasonId') === 'season1'
      ? [episode('a', 1, 1), episode('b', 1, 2)] : [episode('c', 2, 1)] };
    else if (url.pathname === '/Items/m/PlaybackInfo' || url.pathname === '/Items/b/PlaybackInfo') body = {
      PlaySessionId: 'play', MediaSources: [{ Id: 'source', SupportsDirectPlay: !options.convertedPlayback,
        MediaStreams: [{ Type: 'Subtitle', Index: 2, IsDefault: true }],
        TranscodingUrl: '/Videos/m/master.m3u8?SubtitleStreamIndex=2' }],
    };
    await route.fulfill({ json: body });
  });
  await options.beforeNavigate?.();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.locator('main')).toHaveAttribute('data-intro', 'done', { timeout: 15000 });
}

