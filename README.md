# jellyfin-tv
- `packages/jellyfin-core`: platform-independent API, validation and state (step 1: server setup, Quick Connect)
- `apps/web`, `apps/roku`: to come

`npm install && npm test`

## Rules for the core
- No DOM or Node APIs. `tsconfig.json` enforces this (ES2020 library only).
- Everything platform-specific is passed in through `src/platform.ts`.
- Server and stored data reach the app only through a validator.

## Using it
    const jellyfin = createJellyfinCore(platform);
    jellyfin.subscribe(state => render(state));
    await jellyfin.restoreSession();
    await jellyfin.connectToServer('https://media.example.com');
    const attempt = await jellyfin.startQuickConnect();   // show attempt.code
    const user = await attempt.approval;                  // attempt.cancel() to stop

A server address typed without a scheme is treated as https. Type http:// explicitly for a local server.

## Web app
`npm run dev -w @jellyfin-tv/web`, then open the printed address.

The TV layout uses a floating navigation rail, shared media grids, and CSS variables in
`apps/web/src/styles.css` for theming. Home combines Jellyfin's native resume and suggestion
rows with the full movie/show/video catalog. Genre sorting uses the first genre, then title.
Selecting an episode plays it directly; Back restores focus to that episode on the single show page.

Focus scrolling centers items inside each scrollable container and reveals its full edge at the
first/last row or item. The player timeline supports mouse/touch seeking and remote scrubbing:
Left/Right stages a 30-second change, holding accelerates, Select applies, and Back cancels.
Tune `scrubStepSeconds`, `scrubRepeatMilliseconds`, `scrubAccelerationMilliseconds`, and
`scrubMaxMultiplier` in `apps/web/src/config.ts`. Previews use the smallest available Jellyfin
trickplay thumbnails. Enable trickplay generation on the server for titles without previews;
seeking remains available without them.

`npm test` runs the core tests and browser regression tests with mocked Jellyfin responses and
media events. Browser tests use installed Edge on Windows; on other systems install Chromium
with `npx playwright install chromium`. Set `PLAYWRIGHT_CHANNEL` to override the browser channel.
Actual decoding, server conversion, and closing a packaged TV window still need device testing.

Set `hidePosterTitles: true` in `apps/web/src/config.ts` to hide visible poster labels,
including episode series names and missing-art text. Screen-reader names remain available.
Cursor movement and arrow keys share the same focus highlight.

Home's All grid shows shows, collections, and movies outside collections. Opening a collection
shows its contents; selecting a movie opens its details. Movies, search, and Continue watching
still include individual movies. Collection membership and contents are read across all pages,
with up to four collection requests in flight while the Home grid loads.

Becker Bright lighting applies to every browsing screen. The restoring splash, server setup,
and Quick Connect share a Montserrat wordmark whose play triangle anchors the light.
The clock/network capsule has no avatar or keyboard focus stop. The existing collapsing
navigation, server data, title visibility, and playback controls retain their behavior.

The intro waits for both Home grids (including catalog/collection pagination) and the
first screen's artwork to finish loading, then holds for `splashHoldMilliseconds`
(default 1000) in `apps/web/src/config.ts`. Empty/error results also settle, allowing
the viewer to reach retry controls. `splashTransitionMilliseconds` (default 900) controls
the wordmark's move into the Home header, grids/navigation rising from below, and clock
capsule entering from above. Reduced motion skips the entrance animation.

Set `arrowScrollBehavior: 'jump' | 'smooth'` in the same config to choose arrow-key
scrolling (default `jump`). Pointer focus stays in place, and route/focus restoration
still jumps immediately. Reduced motion overrides smooth scrolling.

Configure lighting in `apps/web/src/config.ts` under `light`: `enabled`, `fpsCap`,
`renderScale`, `translucent` (`both`, `tint`, `dim-blur`), `softness`, `intensity`,
`flare`, `motion`, and `followFocus`. These values take precedence over any saved
Light Lab demo configuration; there is no lighting settings UI or localStorage override.
Set `light.enabled: false` to disable rays, flare, and reactive lighting and skip engine
initialization. The sky palette, glass styling, typography, rounded cards, splash/entrance,
and navigation remain the same with lighting on or off.
Video player entry hides both canvases and suspends all light rendering until the view closes,
including while loading, paused, buffering, or showing an error. Hidden tabs also suspend it;
reduced motion renders still frames. See [integration notes](docs/light-integration.md).
