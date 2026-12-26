import { test, expect } from '@playwright/test';
import { signIn } from './fixtures';
import type {} from '../src/light/types';

declare global { interface Window { __lightDraws: number; __canvasContexts: number } }

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

test.describe('Becker Bright lighting', () => {

  test('browsing uses the config file, rounded receivers, glass modes and the clock capsule', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('bb-light-config-v1', JSON.stringify({ intensity: 0, motion: false })));
    await signIn(page);
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().webgl)).toBe(true);
    expect(await page.evaluate(() => window.BBLight!.getConfig().intensity)).toBe(1);
    await expect(page.locator('#bb-rays')).toBeVisible();
    await expect(page.locator('.status-capsule time')).toHaveText(/\d+:\d{2}/);
    await expect(page.locator('.status-capsule .avatar')).toHaveCount(0);
    await expect(page.getByRole('img', { name: /Network available/ })).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByRole('img', { name: 'Network offline' })).toBeVisible();
    await page.context().setOffline(false);
    const poster = page.locator('[data-focus-key="resume-m"]');
    await poster.focus();
    await expect.poll(() => poster.evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue('--li')))).toBeGreaterThan(.5);
    expect(await poster.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
    expect(await poster.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThan(0);
    const backgrounds: string[] = [];
    for (const mode of ['both', 'tint', 'dim-blur'] as const) {
      await page.evaluate((translucent) => window.BBLight!.setConfig({ translucent }), mode);
      backgrounds.push(await page.locator('.sidebar').evaluate((el) => getComputedStyle(el).backgroundColor));
    }
    expect(new Set(backgrounds).size).toBe(3);
    for (const section of ['Movies', 'Shows', 'Collections', 'Search', 'Settings', 'Home']) {
      await page.getByRole('button', { name: section, exact: true }).click();
      await expect(page.locator('#bb-rays')).toBeVisible();
      expect(await page.evaluate(() => window.BBLight!.isPaused())).toBe(false);
    }
    await page.locator('[data-focus-key="all-s"]').click();
    await expect(page.getByRole('heading', { name: 'Green show', exact: true })).toBeVisible();
    await expect(page.locator('.poster[data-light="opaque receives"]').first()).toBeVisible();
    expect(await page.evaluate(() => window.BBLight!.isPaused())).toBe(false);
    // No demo controls or persistence override are added to Settings.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.locator('select, input[type="range"], input[type="checkbox"]')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bb-light-config-v1')!).intensity)).toBe(0);
  });

  test('playback cancels every GPU draw until the player closes, including failures and ended', async ({ page }) => {
    await page.addInitScript(() => {
      window.__lightDraws = 0;
      const draw = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (...args) { window.__lightDraws++; draw.apply(this, args); };
    });
    await signIn(page);
    await expect.poll(() => page.evaluate(() => window.__lightDraws)).toBeGreaterThan(0);
    const open = () => page.locator('[data-focus-key="resume-m"]').click();
    await open();
    await expect(page.locator('.player')).toBeVisible();
    await expect(page.locator('#bb-flare')).toBeHidden();
    const draws = await page.evaluate(() => {
      window.BBLight!.setSource({ x: .2, y: .3 });
      window.BBLight!.refresh();
      window.BBLight!.setConfig({ renderScale: .35 });
      window.dispatchEvent(new Event('resize'));
      return window.__lightDraws;
    });
    await page.waitForTimeout(650); // catches the engine's former delayed still-frame draw
    expect(await page.evaluate(() => window.__lightDraws)).toBe(draws);
    expect(await page.evaluate(() => window.BBLight!.stats())).toMatchObject({ fps: 0, still: true, paused: ['playback'] });
    await page.getByRole('button', { name: 'Exit', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__lightDraws)).toBeGreaterThan(draws);
    await open();
    await page.locator('video').dispatchEvent('ended');
    await expect(page.locator('.player')).toHaveCount(0);
    expect(await page.evaluate(() => window.BBLight!.isPaused())).toBe(false);
    await page.route('https://media.test/Items/m/PlaybackInfo', (route) => route.fulfill({ status: 500 }));
    await open();
    await expect(page.locator('.player')).toBeVisible();
    expect(await page.evaluate(() => window.BBLight!.isPaused())).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.player')).toHaveCount(0);
    expect(await page.evaluate(() => window.BBLight!.isPaused())).toBe(false);
  });

  test('Sort and dialog buttons follow the same corner source as posters', async ({ page }) => {
    await signIn(page);
    const sort = page.locator('[data-focus-key="sort"]');
    await sort.hover();
    await expect(sort).toBeFocused();
    await expect.poll(() => sort.evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue('--li')))).toBeGreaterThan(.8);
    await page.evaluate(() => {
      const original = window.BBLight!.setSource;
      window.BBLight!.setSource = (source) => {
        document.documentElement.dataset.testLightTarget = 'el' in source ? source.el.textContent?.trim() : 'fixed';
        original(source);
      };
    });
    await sort.click();
    await page.getByRole('button', { name: 'Z–A', exact: true }).hover();
    await expect(page.locator('html')).toHaveAttribute('data-test-light-target', 'Z–A');
  });

  for (const lightEnabled of [true, false]) {
  test(`Home waits for every grid and artwork, holds, and animates the logo with lighting ${lightEnabled ? 'on' : 'off'}`, async ({ page }) => {
    let releaseResume!: () => void, releaseCatalog!: () => void, releaseArtwork!: () => void, artworkRequested!: () => void;
    const resume = new Promise<void>((resolve) => { releaseResume = resolve; });
    const catalog = new Promise<void>((resolve) => { releaseCatalog = resolve; });
    const artwork = new Promise<void>((resolve) => { releaseArtwork = resolve; });
    const requested = new Promise<void>((resolve) => { artworkRequested = resolve; });
    const signingIn = signIn(page, { lightEnabled, splashHoldMilliseconds: 300, splashTransitionMilliseconds: 1400, beforeNavigate: async () => {
      await page.route('https://media.test/Users/u/Items/Resume?**', async (route) => { await resume; await route.fallback(); });
      await page.route('https://media.test/Items?**', async (route) => { await catalog; await route.fallback(); });
      await page.route('https://media.test/**/Images/**', async (route) => { artworkRequested(); await artwork; await route.fallback(); });
    } });
    await expect(page.locator('main.intro-loading .brand-splash')).toBeVisible();
    await page.locator('.wordmark').evaluate((el) => el.setAttribute('data-same-logo', 'true'));
    const initial = (await page.locator('.wordmark').boundingBox())!;
    releaseResume();
    await expect(page.locator('main')).toHaveAttribute('data-intro', 'loading');
    await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeHidden();
    releaseCatalog();
    await requested;
    await page.waitForTimeout(450); // longer than the configured hold: artwork must still keep the splash up
    await expect(page.locator('main')).toHaveAttribute('data-intro', 'loading');
    const releasedAt = Date.now();
    releaseArtwork();
    await expect(page.locator('main')).toHaveAttribute('data-intro', 'entering');
    expect(Date.now() - releasedAt).toBeGreaterThanOrEqual(280);
    expect(await page.locator('.browse-content').evaluate((el) => getComputedStyle(el).animationName)).toBe('browse-enter');
    expect(await page.locator('.sidebar').evaluate((el) => getComputedStyle(el).animationName)).toBe('nav-enter');
    expect(await page.locator('.status-capsule').evaluate((el) => getComputedStyle(el).animationName)).toBe('status-enter');
    await signingIn;
    await expect(page.locator('.brand-docked .wordmark')).toHaveAttribute('data-same-logo', 'true');
    const docked = (await page.locator('.wordmark').boundingBox())!;
    expect(docked.y).toBeLessThan(100);
    expect(docked.width).toBeLessThan(initial.width / 2);
    expect(Math.abs(docked.x + docked.width / 2 - 960)).toBeLessThan(2);
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
  }

  test('failed or empty Home grids settle without trapping viewers on the splash', async ({ page }) => {
    await signIn(page, { beforeNavigate: async () => {
      await page.route('https://media.test/Items?**', (route) => route.fulfill({ status: 500 }));
      await page.route('https://media.test/Users/u/Items/Resume?**', (route) => route.fulfill({ json: { Items: [] } }));
    } });
    await expect(page.getByText('Could not load titles.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute('data-intro', 'done');
  });

  test('reduced motion renders still frames, and hidden tabs retain independent pause reasons', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page);
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().receivers)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.BBLight!.stats())).toMatchObject({ fps: 0, still: true });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.BBLight!.pause('playback');
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await page.evaluate(() => window.BBLight!.stats().paused)).toEqual(['playback']);
    await page.evaluate(() => { window.BBLight!.resume('playback'); delete (document as Partial<Document>).hidden; });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().still)).toBe(false);
  });

  test('large libraries only measure nearby receivers and send at most 32 occluders', async ({ page }) => {
    await signIn(page, { largeLibrary: true, catalogSize: 600 });
    await expect(page.locator('.poster')).toHaveCount(616);
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().receivers)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().receivers)).toBeLessThan(100);
    expect(await page.evaluate(() => window.BBLight!.stats().occluders)).toBeLessThanOrEqual(32);
    await page.locator('[data-focus-key="all-movie599"]').focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.evaluate(() => window.BBLight!.stats().occluders)).toBeGreaterThan(0);
  });

  test('the splash and Quick Connect use the self-hosted wordmark without changing sign-in', async ({ page }) => {
    let release!: () => void;
    const restoring = new Promise<void>((resolve) => { release = resolve; });
    await page.addInitScript(() => localStorage.setItem('jellyfin-session', JSON.stringify({ serverUrl: 'https://media.test', serverName: 'Test server', accessToken: 'old' })));
    await page.route('https://media.test/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/Users/Me') { await restoring; return route.fulfill({ status: 401 }); }
      if (url.pathname === '/QuickConnect/Initiate') return route.fulfill({ json: { Code: '123456', Secret: 'secret', Authenticated: false } });
      return route.fulfill({ json: { Code: '123456', Secret: 'secret', Authenticated: false } });
    });
    await page.goto('/');
    await expect(page.locator('main.restoring #splash-source')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Becker Bright' })).toBeVisible();
    release();
    await page.getByRole('button', { name: 'Get a sign-in code' }).click();
    await expect(page.getByRole('img', { name: '123456' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('800 24px Montserrat'))).toBe(true);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Get a sign-in code' })).toBeVisible();
  });

  test('disabling lighting preserves the full theme, layout, branding and behavior without creating canvas contexts', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const appearance = () => page.evaluate(() => ['body', 'main', '.sidebar', '.status-capsule', '.poster', '.brand-docked', '.art', '.grid'].map((selector) => {
      const style = getComputedStyle(document.querySelector(selector)!);
      return Object.fromEntries(['font-family', 'font-size', 'color', 'background-color', 'background-image', 'border-radius', 'padding', 'width', 'height', 'backdrop-filter'].map((property) => [property, style.getPropertyValue(property)]));
    }));
    await signIn(page);
    const enabledAppearance = await appearance();
    await page.addInitScript(() => {
      window.__canvasContexts = 0;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        window.__canvasContexts++;
        return getContext.apply(this, args);
      } as typeof getContext;
    });
    await signIn(page, { lightEnabled: false });
    expect(await appearance()).toEqual(enabledAppearance);
    await expect(page.locator('html')).toHaveClass(/bb-theme/);
    await expect(page.locator('html')).not.toHaveClass(/bb-light-active/);
    expect(await page.evaluate(() => window.__canvasContexts)).toBe(0);
    await expect(page.locator('.brand-docked')).toBeVisible();
    await expect(page.locator('.sidebar')).toHaveClass(/bb-glass/);
    await expect(page.locator('.status-capsule')).toHaveClass(/bb-glass/);
    await expect(page.locator('#bb-rays')).toBeHidden();
    await expect(page.locator('#bb-flare')).toBeHidden();
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.sidebar')).toHaveClass(/expanded/);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.player')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-focus-key="resume-m"]')).toBeFocused();
  });

  test('without WebGL the real library still loads and navigates', async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        return type === 'webgl' ? null : getContext.apply(this, [type, ...args] as Parameters<typeof getContext>);
      } as typeof getContext;
    });
    await signIn(page);
    expect(await page.evaluate(() => window.BBLight!.stats().webgl)).toBe(false);
    await page.locator('[data-focus-key="all-s"]').click();
    await expect(page.getByRole('heading', { name: 'Green show', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  });
});

