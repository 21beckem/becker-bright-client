# Becker Bright web integration

The handoff engine is copied into the web app; no runtime dependency on the handoff folder
or prototype's data, navigation, fake player, or settings panel is shipped.

## Configuration

`apps/web/src/config.ts` is the source of lighting configuration. `light.enabled` switches
the integration and its sky/glass theme off. Remaining options are the handoff defaults:
30 fps, half resolution, all translucent effects, softness 0.65, intensity 1, flare,
animation, and focus-follow enabled. Use `translucent: 'both' | 'tint' | 'dim-blur'`
to compare glass modes. The client initializes with `persist: false`, so the prototype's
`bb-light-config-v1` localStorage entry is neither read nor written. No settings UI was added.

## Files and hooks

| File under `apps/web/` | Purpose |
| --- | --- |
| `index.html` | Decorative, initially hidden canvases before and after the app root; branded page title. |
| `src/config.ts` | Typed lighting options, including the off switch. |
| `src/main.tsx` | Loads the companion CSS after the original stylesheet. |
| `src/App.tsx` | Installs/cleans up the integration once, derives splash/browsing/player state from the real session and screen stack, renders the brand and clock capsule, marks glass navigation and receiving nav buttons. |
| `src/light/integration.ts` | Focus listeners use the existing browser focus without moving it; top-left source with fixed fallback, triangle source on auth screens, player pause/resume, hides layers during playback, cleanup. Dialog focus preserves the existing source. |
| `src/light/types.ts` | TypeScript API/config declarations for the classic-script engine. |
| `src/light/light-engine.js` | Supplied rounded-rectangle WebGL/Canvas2D engine with targeted lifecycle and pause fixes described below. |
| `src/light/bb-light.css` | Supplied canvas, glass, rim, sheen, glow and palette helpers. |
| `src/styles.css` | Theme gated on `.bb-enabled`: sky on body, transparent intermediates, root above rays, rounded cards, scaled focus without a white ring, thin progress bars, wordmark, status capsule, reduced-motion styling. |
| `src/components/BrandWordmark.tsx` | Text-based Montserrat splash/login brand with the play-triangle source. |
| `src/components/StatusPanel.tsx` | Local clock and browser network-availability indicator; no avatar. Network availability is not a server health probe. |
| `src/screens/PosterGrid.tsx` | Shared cards block and receive light on their visible rounded box; existing artwork, hidden-title option, accessible names, focus keys, and actions remain. |
| `src/screens/DetailsScreen.tsx` | Rounded details art blocks/receives light; play/resume buttons receive and follow light. |
| `src/components/Modal.tsx` | The real dialog box blocks light. Its existing body portal stays above the flare. |
| `public/webfonts/Montserrat-Variable.ttf`, `Montserrat-OFL.txt` | Self-hosted font and license from the [Google Fonts Montserrat source](https://github.com/google/fonts/tree/main/ofl/montserrat). |
| `tests/tv.spec.ts`, `tests/fixtures.ts`, `tests/light.spec.ts` | Existing regression coverage, extracted shared mock fixtures with pagination, plus rendering, configuration, player suspension, auth, reduced motion, visibility, large-library, disabled-engine, and unavailable-WebGL checks. |

The custom navigator, remote navigation, focus scrolling, media API/core, player component,
and Settings UI do not require changes. Home still uses actual resume/catalog results;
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

Implementation verification: 12 core tests and all 28 browser tests passed. Four relevant
rendering/details tests passed again after the final details-art overlay adjustment. The
production build passed, including the bundled font and relative asset URLs; Vite retains
the existing large-chunk advisory. Login, Home, and expanded-navigation screenshots were
opened and inspected. The playback test instruments actual WebGL draw calls and verifies
zero draws during source/config/resize updates while the player is open.
