import { test, expect, Page } from '@playwright/test';

const movie = { Id: 'm', Name: 'Blue movie', Type: 'Movie', Genres: ['Drama'], Overview: 'A movie overview.' };
const show = { Id: 's', Name: 'Green show', Type: 'Series', Genres: ['Comedy'], Overview: 'The overall show overview.', ImageTags: { Thumb: 'show-art' } };
const episode = (id: string, season: number, number: number) => ({
  Id: id, Name: `Episode ${id}`, Type: 'Episode', SeriesId: 's', SeriesName: 'Green show',
  ParentIndexNumber: season, IndexNumber: number, Overview: `Overview of ${id}.`,
});

async function signIn(page: Page, options: { largeLibrary?: boolean; convertedPlayback?: boolean } = {}) {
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
        ...(options.largeLibrary ? Array.from({ length: 24 }, (_, index) => ({ ...movie, Id: `movie${index}` })) : [])]
        .filter((item) => types.split(',').includes(item.Type) && item.Name.toLowerCase().includes(search));
      if (url.searchParams.get('SortOrder') === 'Descending') items.reverse();
      body = { Items: items, TotalRecordCount: items.length };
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
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
}

test('mixed home rows, section Back behavior, safe exit focus, and browser Back', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-focus-key="resume-m"]')).toBeVisible();
  await expect(page.locator('[data-focus-key="resume-a"]')).toBeVisible();
  await expect(page.locator('[data-focus-key="all-s"]')).toBeVisible();
  await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
  await page.getByRole('button', { name: 'Movies', exact: true }).click();
  await expect(page.locator('[data-focus-key="all-m"]')).toBeVisible();
  await expect(page.locator('[data-focus-key="all-s"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Exit Jellyfin TV?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Exit app', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Shows', exact: true }).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Exit Jellyfin TV?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
});

test('subtitles default off, disable native defaults, and persist both preferences across reloads', async ({ page }) => {
  await signIn(page);
  const openPlayer = () => page.locator('[data-focus-key="resume-m"]').click();
  await openPlayer();
  const subtitles = page.getByRole('button', { name: 'Subtitles: Off', exact: true });
  await expect(subtitles).toBeEnabled();
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => {
    const track = video.addTextTrack('subtitles', 'English', 'en');
    track.mode = 'showing';
    return video.textTracks.length;
  })).toBe(1);
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.textTracks[0].mode)).toBe('disabled');
  const enabledRequest = page.waitForRequest((request) => request.url().endsWith('/PlaybackInfo') && request.postDataJSON()?.SubtitleStreamIndex === 2);
  await subtitles.click();
  expect((await enabledRequest).postDataJSON().AlwaysBurnInSubtitleWhenTranscoding).toBe(true);
  await expect(page.getByRole('button', { name: 'Subtitles: On', exact: true })).toBeEnabled();
  await page.reload();
  const restoredRequest = page.waitForRequest((request) => request.url().endsWith('/PlaybackInfo') && request.postDataJSON()?.SubtitleStreamIndex === 2);
  await openPlayer();
  await restoredRequest;
  const on = page.getByRole('button', { name: 'Subtitles: On', exact: true });
  await expect(on).toBeEnabled();
  const disabledRequest = page.waitForRequest((request) => request.url().endsWith('/PlaybackInfo') && !('SubtitleStreamIndex' in request.postDataJSON()));
  await on.click();
  await disabledRequest;
  await expect(subtitles).toBeEnabled();
  await page.reload();
  await openPlayer();
  await expect(subtitles).toBeEnabled();
});

test('subtitle toggle changes the actual converted stream URL, including a stale server default', async ({ page }) => {
  const streamRequests: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/Videos/m/master.m3u8') streamRequests.push(url);
  });
  await signIn(page, { convertedPlayback: true });
  await page.locator('[data-focus-key="resume-m"]').click();
  await expect.poll(() => streamRequests.length).toBeGreaterThan(0);
  expect(streamRequests[0].searchParams.has('SubtitleStreamIndex')).toBe(false);
  await page.getByRole('button', { name: 'Subtitles: Off', exact: true }).click();
  await expect.poll(() => streamRequests.some((url) => url.searchParams.get('SubtitleStreamIndex') === '2')).toBe(true);
  await expect(page.getByRole('button', { name: 'Subtitles: On', exact: true })).toBeEnabled();
  const count = streamRequests.length;
  await page.getByRole('button', { name: 'Subtitles: On', exact: true }).click();
  await expect.poll(() => streamRequests.length).toBeGreaterThan(count);
  expect(streamRequests.at(-1)!.searchParams.has('SubtitleStreamIndex')).toBe(false);
});

test('sign out requires confirmation and cancel restores its trigger', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.click();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(signOut).toBeFocused();
  await signOut.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Get a sign-in code' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jellyfin-session')!).accessToken)).toBeUndefined();
});

test('navbar starts collapsed, opens only from the left edge, and overlays content', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav).not.toHaveClass(/expanded/);
  const content = page.locator('.screen-content');
  const initialBounds = await content.boundingBox();
  await page.locator('[data-focus-key="resume-m"]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(nav).toHaveClass(/expanded/);
  expect((await content.boundingBox())?.x).toBe(initialBounds?.x);
  expect((await nav.boundingBox())!.x + (await nav.boundingBox())!.width).toBeGreaterThan(initialBounds!.x);
  await nav.getByRole('button', { name: 'Movies', exact: true }).click();
  await expect(nav).not.toHaveClass(/expanded/);
  await expect(page.locator('[data-focus-key="all-m"]')).toBeFocused();
  for (const section of ['Home', 'Movies', 'Shows', 'Search', 'Settings']) {
    await nav.getByRole('button', { name: section, exact: true }).click();
    await expect(nav).not.toHaveClass(/expanded/);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.screen-content'))).toBe(true);
    for (let index = 0; index < 12; index++) await page.keyboard.press('ArrowUp');
    await expect(nav).not.toHaveClass(/expanded/);
    expect(await page.evaluate(() => !!document.activeElement?.closest('.sidebar'))).toBe(false);
  }
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  await page.locator('[data-focus-key="resume-a"]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
  await expect(nav).not.toHaveClass(/expanded/);
  await page.keyboard.press('ArrowLeft');
  await expect(nav).toHaveClass(/expanded/);
});

test('on-screen keyboard supports arrows and cursor input with results on the right', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'B', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'C', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'I', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'B', exact: true }).click();
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await expect(page.getByRole('textbox')).toHaveValue('BL');
  await expect(page.locator('[data-focus-key="search-m"]')).toBeVisible();
  await page.getByRole('button', { name: 'Delete last character', exact: true }).click();
  await expect(page.getByRole('textbox')).toHaveValue('B');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByRole('textbox')).toHaveValue('');
});

test('sort dialog sends the chosen sort and browser Back dismisses it', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Sort: A–Z', exact: true }).click();
  const request = page.waitForRequest((request) => new URL(request.url()).searchParams.get('SortBy') === 'PremiereDate,SortName');
  await page.getByRole('button', { name: 'Release date (newest)', exact: true }).click();
  await request;
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
  await page.getByRole('button', { name: 'Sort: Release date (newest)', exact: true }).click();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
});

test('sorting focuses the first new result instead of a remembered or hovered title', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="all-s"]').click();
  await expect(page.locator('[data-focus-key="episode-a"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
  await page.getByRole('button', { name: 'Sort: A–Z', exact: true }).click();
  await page.getByRole('button', { name: 'A–Z', exact: true }).click();
  await expect(page.locator('[data-focus-key="all-m"]')).toBeFocused();
  await page.locator('[data-focus-key="all-m"]').hover();
  await page.getByRole('button', { name: 'Sort: A–Z', exact: true }).click();
  await page.getByRole('button', { name: 'Release date (newest)', exact: true }).click();
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
});

test('vertical arrows follow the Home sections and hidden scrollbars still allow scrolling', async ({ page }) => {
  await signIn(page, { largeLibrary: true });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport);
    const first = page.locator('[data-focus-key="all-m"]');
    await first.focus();
    await first.scrollIntoViewIfNeeded();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
    await page.locator('[data-focus-key="resume-m"]').focus();
    await page.keyboard.press('ArrowDown');
    await expect(first).toBeFocused();
  }
  const row = page.getByRole('region', { name: 'Continue watching', exact: true }).locator('.media-row');
  await expect.poll(() => row.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await row.locator('button').last().focus();
  await row.locator('button').last().scrollIntoViewIfNeeded();
  expect(await row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await row.evaluate((element) => getComputedStyle(element, '::-webkit-scrollbar').display)).toBe('none');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement, '::-webkit-scrollbar').display)).toBe('none');
  await page.locator('[data-focus-key="all-movie23"]').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('one show page exposes every season and episode focus updates details in place', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="all-s"]').click();
  await expect(page.getByRole('heading', { name: 'Season 1', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Season 2', exact: true })).toBeVisible();
  const artwork = await page.locator('.details > .art img').getAttribute('src');
  await page.locator('[data-focus-key="episode-a"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-focus-key="episode-b"]')).toBeFocused();
  await expect(page.getByText('Overview of b.', { exact: true })).toBeVisible();
  await expect(page.locator('.details > .art img')).toHaveAttribute('src', artwork!);
  await page.locator('[data-focus-key="episode-c"]').focus();
  await expect(page.getByRole('heading', { name: 'Green show', exact: true })).toBeInViewport();
  await expect(page.locator('.details > .art img')).toHaveAttribute('src', artwork!);
  await page.locator('[data-focus-key="episode-b"]').focus();
  await expect(page.getByRole('heading', { name: 'Green show', exact: true })).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('.player')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-focus-key="episode-b"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
});

test('refresh preserves a single history guard and confirmed exit leaves the app', async ({ page }) => {
  await page.goto('/?previous');
  await signIn(page);
  const length = await page.evaluate(() => history.length);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(length);
  // Browser tabs exit to their previous page; packaged TV windows call window.close.
  await page.evaluate(() => {
    (window as Window & { closeCalled?: boolean }).close = () => { (window as Window & { closeCalled?: boolean }).closeCalled = true; };
  });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Exit app', exact: true }).click();
  await page.waitForURL('**/?previous');
});

test('loading keeps initial controls visible and buffering is shown with controls hidden', async ({ page }) => {
  await signIn(page);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.locator('[data-focus-key="resume-m"]').click();
  await expect(page.locator('.buffering')).toBeVisible();
  await page.clock.runFor(6000);
  await expect(page.locator('.player header')).toBeVisible();
  await page.locator('video').evaluate((video) => video.dispatchEvent(new Event('playing')));
  await expect(page.locator('.buffering')).toHaveCount(0);
  await page.clock.runFor(3999);
  await expect(page.locator('.player header')).toBeVisible();
  await page.clock.runFor(2);
  await expect(page.locator('.player header')).toHaveCount(0);
  await page.locator('video').evaluate((video) => video.dispatchEvent(new Event('waiting')));
  await expect(page.locator('.buffering')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.clock.runFor(6000);
  await expect(page.locator('.player header')).toBeVisible();
  await page.locator('video').evaluate((video) => video.dispatchEvent(new Event('playing')));
  await page.clock.runFor(4001);
  await expect(page.locator('.player header')).toHaveCount(0);
});


test('focus scrolling centers row items and exposes the Home heading and row ends', async ({ page }) => {
  await signIn(page, { largeLibrary: true });
  await page.locator('[data-focus-key="all-movie23"]').focus();
  await page.locator('[data-focus-key="all-movie23"]').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await page.locator('[data-focus-key="resume-m"]').focus();
  await page.keyboard.press('ArrowUp');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeInViewport();
  await page.locator('[data-focus-key="resume-m"]').focus();
  const row = page.getByRole('region', { name: 'Continue watching', exact: true }).locator('.media-row');
  for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight');
  const offset = await row.evaluate((element) => {
    const focused = document.activeElement!.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    return Math.abs(focused.left + focused.width / 2 - bounds.left - bounds.width / 2);
  });
  expect(offset).toBeLessThan(2);
  for (let index = 0; index < 16; index++) await page.keyboard.press('ArrowRight');
  expect(await row.evaluate((element) => Math.abs(element.scrollWidth - element.clientWidth - element.scrollLeft))).toBeLessThan(2);
});

test('remote scrubbing previews without seeking, accelerates on hold, and commits with Select', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="resume-m"]').click();
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    Object.defineProperty(video, 'duration', { value: 10000, configurable: true });
    video.currentTime = 100;
    video.dispatchEvent(new Event('durationchange'));
    video.dispatchEvent(new Event('timeupdate'));
    video.dispatchEvent(new Event('playing'));
  });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '130');
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(100);
  await expect(page.getByAltText('Seek preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(slider).toHaveAttribute('aria-valuenow', '100');
  await expect(page.locator('.player')).toBeVisible();
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(3200);
  await page.keyboard.up('ArrowRight');
  expect(Number(await slider.getAttribute('aria-valuenow'))).toBeGreaterThan(100 + 17 * 30);
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(100);
  const target = Number(await slider.getAttribute('aria-valuenow'));
  await page.keyboard.press('Enter');
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(target);
  const bounds = (await slider.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width * .75, bounds.y + bounds.height / 2);
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(7300);
});

test('player action row defaults to Play/Pause and hidden controls cannot scrub', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="resume-m"]').click();
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    Object.defineProperty(video, 'duration', { value: 1000, configurable: true });
    video.currentTime = 100;
    video.dispatchEvent(new Event('durationchange'));
    video.dispatchEvent(new Event('timeupdate'));
    video.dispatchEvent(new Event('playing'));
  });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const slider = page.getByRole('slider', { name: 'Playback position' });
  const play = page.locator('[data-default-focus]');
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Subtitles: Off', exact: true }).focus();
    await page.keyboard.press('ArrowUp');
    await expect(slider).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(play).toBeFocused();
  }
  await slider.focus();
  await page.clock.runFor(4001);
  await expect(page.locator('.player header')).toHaveCount(0);
  await expect(page.locator('video')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(105);
  await page.keyboard.press('ArrowUp');
  await page.clock.runFor(1);
  await expect(play).toBeFocused();
});

test('cursor shares focus and menu entry defaults to the active section', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="all-m"]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-focus-key="nav-home"]')).toBeFocused();
  await page.getByRole('button', { name: 'Shows', exact: true }).click();
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-focus-key="nav-shows"]')).toBeFocused();
  await page.getByRole('button', { name: 'Shows', exact: true }).click();
  await page.locator('[data-focus-key="all-s"]').click();
  const episode = page.locator('[data-focus-key="episode-b"]');
  await episode.hover();
  await expect(episode).toBeFocused();
  await expect(page.getByText('Overview of b.', { exact: true })).toBeVisible();
  expect(await episode.evaluate((element) => getComputedStyle(element).filter)).toBe('none');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-focus-key="episode-a"]')).toBeFocused();
  await expect(page.getByText('Overview of a.', { exact: true })).toBeVisible();
});

test('hidePosterTitles removes visible labels but preserves accessible names', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.evaluate(async () => {
    const { config } = await import('/src/config.ts');
    config.hidePosterTitles = true;
  });
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  const episode = page.locator('[data-focus-key="resume-a"]');
  await expect(episode).toBeVisible();
  await expect(episode).toHaveText('');
  await expect(episode).toHaveAccessibleName('Green show: Episode a');
  await expect(page.locator('[data-focus-key="all-m"]')).toHaveText('');
  await expect(page.locator('[data-focus-key="all-m"]')).toHaveAccessibleName('Blue movie');
});

test('Right from the menu restores the first item of the content row it was entered from', async ({ page }) => {
  await signIn(page, { largeLibrary: true });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const first = page.locator('[data-focus-key="resume-m"]');
  await first.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(first).toBeFocused();
  await expect(nav).not.toHaveClass(/expanded/);

  const grid = page.getByRole('region', { name: 'All titles' }).locator('.grid');
  const rowKeys = await grid.locator('button.poster').evaluateAll((items) => {
    const firstTop = items[0].getBoundingClientRect().top;
    const row = items.filter((item) => item.getBoundingClientRect().top > firstTop + 2);
    const top = row[0].getBoundingClientRect().top;
    return row.filter((item) => Math.abs(item.getBoundingClientRect().top - top) < 2)
      .map((item) => (item as HTMLElement).dataset.focusKey!);
  });
  const leftmost = page.locator(`[data-focus-key="${rowKeys[0]}"]`);
  await leftmost.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(nav).toHaveClass(/expanded/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await expect(leftmost).toBeFocused();

  // Cursor entry can originate in the middle of a row, but Right still returns to its first item.
  await page.locator(`[data-focus-key="${rowKeys[1]}"]`).focus();
  await nav.getByRole('button', { name: 'Settings', exact: true }).hover();
  await expect(nav.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(leftmost).toBeFocused();
  await expect(nav).not.toHaveClass(/expanded/);

  // Changing pages discards the old row's detached controls.
  await page.getByRole('button', { name: 'Shows', exact: true }).click();
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-focus-key="all-s"]')).toBeFocused();
});


test('local icons load and player controls expose their state', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('.sidebar .fa-solid')).toHaveCount(6);
  expect(await page.evaluate(async () => {
    await document.fonts.load('900 20px "Font Awesome 6 Free"');
    return document.fonts.check('900 20px "Font Awesome 6 Free"');
  })).toBe(true);
  await page.locator('[data-focus-key="resume-m"]').click();
  const spinner = page.locator('.buffering .fa-spinner');
  await expect(spinner).toHaveCSS('animation-name', 'fa-spin');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(spinner).toHaveCSS('animation-iteration-count', '1');
  await expect(page.getByRole('button', { name: 'Pause', exact: true }).locator('.fa-pause')).toBeVisible();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true }).locator('.fa-play')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exit', exact: true })).toBeVisible();
});

test('custom timeline clamps dragging, cancels drafts, and disables unknown duration', async ({ page }) => {
  await signIn(page);
  await page.locator('[data-focus-key="resume-m"]').click();
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await expect(slider).toHaveAttribute('aria-disabled', 'true');
  await slider.dispatchEvent('keydown', { key: 'End' });
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await page.locator('video').evaluate((video: HTMLVideoElement) => {
    Object.defineProperty(video, 'duration', { value: 1000, configurable: true });
    video.currentTime = 100;
    video.dispatchEvent(new Event('durationchange'));
    video.dispatchEvent(new Event('timeupdate'));
  });
  await slider.focus();
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', '1000');
  await page.keyboard.press('Escape');
  await expect(slider).toHaveAttribute('aria-valuenow', '100');
  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width + 20, bounds.y);
  await expect(slider).toHaveAttribute('aria-valuenow', '1000');
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(100);
  await page.mouse.up();
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(1000);
  await slider.focus();
  await page.keyboard.press('Home');
  await page.getByRole('button', { name: 'Pause', exact: true }).focus();
  await expect(slider).toHaveAttribute('aria-valuenow', '1000');
  await slider.focus();
  await page.keyboard.press('Home');
  await slider.dispatchEvent('pointercancel', { pointerId: 42 });
  await expect(slider).toHaveAttribute('aria-valuenow', '1000');
});


test('Home shows collections instead of their movies and collection navigation restores focus', async ({ page }) => {
  await signIn(page);
  const collection = { Id: 'box', Name: 'Movie collection', Type: 'BoxSet' };
  const standalone = { ...movie, Id: 'solo', Name: 'Standalone movie' };
  await page.route('https://media.test/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/Items/box') return route.fulfill({ json: collection });
    if (url.pathname !== '/Items') return route.fallback();
    const types = url.searchParams.get('IncludeItemTypes')?.split(',');
    const items = url.searchParams.get('ParentId') === 'box' ? [movie, show]
      : [collection, movie, standalone, show].filter((item) => types?.includes(item.Type));
    return route.fulfill({ json: { Items: items, TotalRecordCount: items.length } });
  });
  await page.reload();
  const all = page.getByRole('region', { name: 'All titles', exact: true });
  await expect(all.getByRole('button', { name: 'Movie collection', exact: true })).toBeVisible();
  await expect(all.getByRole('button', { name: 'Standalone movie', exact: true })).toBeVisible();
  await expect(all.getByRole('button', { name: 'Green show', exact: true })).toBeVisible();
  await expect(all.getByRole('button', { name: 'Blue movie', exact: true })).toHaveCount(0);
  await all.getByRole('button', { name: 'Movie collection', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Movie collection', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Blue movie', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Blue movie', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Blue movie', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(all.getByRole('button', { name: 'Movie collection', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Movies', exact: true }).click();
  await expect(all.getByRole('button', { name: 'Blue movie', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Collections', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Collections', exact: true })).toBeVisible();
  await expect(all.locator('button.poster')).toHaveCount(1);
  await all.getByRole('button', { name: 'Movie collection', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'In this collection' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(all.getByRole('button', { name: 'Movie collection', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Sort: A\u2013Z', exact: true }).click();
  const sorted = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/Items' && url.searchParams.get('IncludeItemTypes') === 'BoxSet'
      && url.searchParams.get('SortOrder') === 'Descending';
  });
  await page.getByRole('button', { name: 'Z\u2013A', exact: true }).click();
  await sorted;
  await expect(all.getByRole('button', { name: 'Sort: Z\u2013A', exact: true })).toBeVisible();

});
