# Becker Bright web integration

The handoff engine is copied into the web app; no runtime dependency on the handoff folder
or prototype's data, navigation, fake player, or settings panel is shipped.

## Configuration

`apps/web/src/config.ts` is the source of lighting configuration. `light.enabled: false`
only skips the light engine, canvases, flare, and light-reactive overlays. The theme,
glass appearance, typography, cards, splash timing, and entrance remain unchanged.
The permanent `.bb-theme` class owns appearance; `.bb-light-active` only exposes the
running engine's canvases. Use `translucent: 'both' | 'tint' | 'dim-blur'`
to compare glass modes. The client initializes with `persist: false`, so the prototype's
`bb-light-config-v1` localStorage entry is neither read nor written. No settings UI was added.

Startup and navigation options live alongside `light` in the same config:

- `splashHoldMilliseconds: 1000`: additional delay after both Home resources and initially
  visible artwork settle. Pagination and collection lookups are included in catalog readiness;
  offscreen artwork remains lazy. Failed images and failed/empty grids count as settled.
- `splashTransitionMilliseconds: 900`: entrance duration. The same wordmark DOM moves from
  the splash to the top-center Home header. Content/navigation slide up while the status
  capsule slides down. Reduced motion skips these animations, retaining the configured hold.
- `arrowScrollBehavior: 'jump' | 'smooth'`: arrow-key scrolling only, default `jump`.
  Route restoration remains immediate; reduced motion always jumps.

## Files and hooks

| File under `apps/web/` | Purpose |
| --- | --- |
| `index.html` | Permanent `.bb-theme` class, decorative initially hidden canvases before and after the app root, branded page title. |
| `src/config.ts` | Typed lighting options, including the off switch. |
| `src/main.tsx` | Loads the companion CSS after the original stylesheet; applies the configured glass mode even with the engine disabled. |
| `src/App.tsx` | Installs/cleans up the integration once, derives splash/browsing/player state, keeps Home mounted but inert during loading/hold, orchestrates the entrance, focuses the first option without scrolling toward temporary animation transforms. |
| `src/homeArtwork.ts` | Cancellable wait for first-screen Home artwork; errors settle and offscreen images remain lazy. |
| `src/screens/HomeScreen.tsx`, `src/screens/CatalogGrid.tsx`, `src/screens/LibraryScreen.tsx` | Report Home resource readiness; Sort receives light on its visible button. |
| `src/focusScroll.ts`, `src/remoteNavigation.ts` | Explicit scroll behavior for arrow-driven focus, preserving immediate route restoration and reduced-motion preferences. |
| `src/light/integration.ts` | Focus listeners use existing browser focus without moving it; every button/input/slider follows the top-left recipe, including Sort and dialog buttons. Triangle source during the splash/auth, player pause/resume, hidden playback layers, cleanup. |
| `src/light/types.ts` | TypeScript API/config declarations for the classic-script engine. |
| `src/light/light-engine.js` | Supplied rounded-rectangle WebGL/Canvas2D engine with targeted lifecycle and pause fixes described below. |
| `src/light/bb-light.css` | Supplied canvas, glass, rim, sheen, glow and palette helpers. |
| `src/styles.css` | Permanent `.bb-theme`: sky on body, transparent intermediates, root above rays, rounded cards, scaled focus without a white ring, thin progress bars, wordmark, status capsule, reduced-motion styling. `.bb-light-active` only controls light canvases and reactive glow. |
| `src/components/BrandWordmark.tsx` | Text-based Montserrat splash/login brand with the play-triangle source. |
| `src/components/StatusPanel.tsx` | Local clock and browser network-availability indicator; no avatar. Network availability is not a server health probe. |
| `src/screens/PosterGrid.tsx` | Shared cards block and receive light on their visible rounded box; existing artwork, hidden-title option, accessible names, focus keys, and actions remain. |
| `src/screens/DetailsScreen.tsx` | Rounded details art blocks/receives light; play/resume buttons receive and follow light. |
| `src/components/Modal.tsx` | The real dialog box blocks light. Its existing body portal stays above the flare. |
| `public/webfonts/Montserrat-Variable.ttf`, `Montserrat-OFL.txt` | Self-hosted font and license from the [Google Fonts Montserrat source](https://github.com/google/fonts/tree/main/ofl/montserrat). |
| `tests/tv.spec.ts`, `tests/fixtures.ts`, `tests/light.spec.ts` | Existing regression coverage, extracted shared mock fixtures with pagination, plus rendering, configuration, player suspension, auth, reduced motion, visibility, large-library, disabled-engine, and unavailable-WebGL checks. |

The custom navigator, media API/core, player component, and Settings UI remain unchanged.
Remote navigation adds configurable scrolling without changing directional selection.
Home still uses actual resume/catalog results;
search, collections, movies, shows, episode rows, and details share the same lighting path.

## Engine changes from the handoff

- Pausing cancels the loop, pending still-frame draws, delayed transition draws, and pending
  resize work. Frame entry and delayed callbacks refuse to draw while any pause reason remains.
  Resolution and viewport changes defer GPU resizing until resumed. CSS also hides both
  canvases during playback so a frozen flare cannot overlay video or controls.
- `init({ config, persist })` supports config-file ownership without changing the standalone
  engine's default persistence behavior. Initialization is idempotent.
- `destroy()` disconnects observers/listeners, cancels scheduled work, clears receiver variables,
  and releases GPU resources when the Solid app unmounts (including development hot reload).
- Still frames refresh on scroll. Reduced-motion users get a fixed source with no drift,
  including on browsers using the older media-query listener API. Initially hidden tabs pause.
- Disconnected source elements resolve to the fixed fallback point.
- Targets inside `data-light-hidden` containers are excluded while Home loads behind the
  splash, so unrevealed cards cannot cast shadows over the splash rays. Once revealed,
  normal per-frame geometry follows the entrance transforms.

Rounded-rectangle shadow math, soft penumbra, three translucent modes, one-light design,
presets, receiver smoothing across rescans, viewport filtering, and the 32-occluder cap remain.
No ray fallback was added. WebGL-unavailable browsers keep a functioning client; older TV
browsers may omit CSS glass/mask effects they do not support. Real decoding and hardware GPU
performance still require device checks; software WebGL frame rates are not product benchmarks.

## Validation

Run `npm test` for the core and browser regression suites, and
`npm run build -w @jellyfin-tv/web` for the production bundle. Lighting tests use software
WebGL in the installed Edge channel on Windows. Visual checks should use real Jellyfin
artwork or temporary mocked art, never the prototype's fake library as application data.

Coverage includes delayed grids and artwork, configured hold timing, persistent logo DOM,
the three entrance animations, first-option focus without page scrolling, error/empty-grid
recovery, Sort/dialog focus-follow, and smooth/jump/reduced-motion scrolling. The playback
test instruments actual WebGL draw calls and verifies zero draws during source/config/resize
updates while the player is open. Loading-splash, entrance, and docked-Home screenshots
were opened and inspected. Vite retains the existing large-chunk advisory.
