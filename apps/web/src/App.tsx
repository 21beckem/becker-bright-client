import { Icon } from "./components/Icon";
import { createJellyfinCore, JellyfinError, QuickConnectAttempt, SessionState } from '@jellyfin-tv/core';
import { createEffect, createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { createBrowserPlatform } from './platform/browserPlatform';
import { config } from './config';
import { createNavigator, Section } from './navigator';
import { ConfirmModal } from './components/Modal';
import { focusAndScroll } from './focusScroll';
import { DetailsScreen } from './screens/DetailsScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { ServerScreen } from './screens/ServerScreen';
import { SignInScreen } from './screens/SignInScreen';
import { BrandWordmark } from './components/BrandWordmark';
import { StatusPanel } from './components/StatusPanel';
import { installLight } from './light/integration';
import { waitForHomeArtwork } from './homeArtwork';

export function App() {
  const jellyfin = createJellyfinCore(createBrowserPlatform(), { imageStyle: config.imageStyle });
  const [session, setSession] = createSignal<SessionState>(jellyfin.getState());
  const [isRestoring, setIsRestoring] = createSignal(true);
  const [isBusy, setIsBusy] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');
  const navigator = createNavigator();
  const [isNavOpen, setIsNavOpen] = createSignal(false);
  const [confirmation, setConfirmation] = createSignal<'signOut' | 'exit'>();
  const [intro, setIntro] = createSignal<'loading' | 'entering' | 'done'>(config.light.enabled ? 'loading' : 'done');
  const [homeReady, setHomeReady] = createSignal(false);
  const sections: { id: Section; label: string; icon: string }[] = [
    { id: 'search', label: 'Search', icon: 'magnifying-glass' }, { id: 'home', label: 'Home', icon: 'house' },
    { id: 'movies', label: 'Movies', icon: 'film' }, { id: 'shows', label: 'Shows', icon: 'tv' },
    { id: 'collections', label: 'Collections', icon: 'layer-group' },
    { id: 'settings', label: 'Settings', icon: 'gear' },
  ];
  navigator.setExitHandler(() => setConfirmation('exit'));
  let currentAttempt: QuickConnectAttempt | undefined;
  const authMode = () => isRestoring() || session().status !== 'signedIn' || navigator.current().name === 'server';
  const loadingHome = createMemo(() => config.light.enabled && session().status === 'signedIn' && intro() === 'loading');
  const showBrand = () => config.light.enabled && (authMode() || (navigator.current().name === 'library' && navigator.section() === 'home'));
  const brandMode = () => isRestoring() || loadingHome() ? 'splash' : authMode() ? 'auth' : 'docked';

  // Home mounts behind the splash, so readiness reflects the actual grids we will reveal.
  createEffect(() => {
    if (!loadingHome() || isRestoring() || !homeReady()) return;
    const abort = new AbortController();
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      const content = document.querySelector<HTMLElement>('.screen-content');
      if (!content) return;
      void Promise.all([waitForHomeArtwork(content, abort.signal), document.fonts?.ready]).then(() => {
        if (abort.signal.aborted) return;
        timer = window.setTimeout(() => {
          const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          setIntro(reduced || config.splashTransitionMilliseconds <= 0 ? 'done' : 'entering');
        }, Math.max(0, config.splashHoldMilliseconds));
      });
    });
    onCleanup(() => { abort.abort(); cancelAnimationFrame(frame); window.clearTimeout(timer); });
  });

  createEffect(() => {
    if (intro() !== 'entering') return;
    const timer = window.setTimeout(() => {
      setIntro('done');
      window.BBLight?.refresh();
    }, Math.max(0, config.splashTransitionMilliseconds));
    onCleanup(() => window.clearTimeout(timer));
  });

  onMount(() => {
    const blockIntroInput = (event: KeyboardEvent) => {
      if (loadingHome() && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Tab'].includes(event.key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener('keydown', blockIntroInput, true);
    onCleanup(() => document.removeEventListener('keydown', blockIntroInput, true));
  });

  onMount(() => {
    if (!config.light.enabled) return;
    const light = installLight();
    createEffect(() => {
      const playing = session().status === 'signedIn' && navigator.current().name === 'player';
      light.setScreen(playing ? 'player' : authMode() || loadingHome() ? 'splash' : 'home');
    });
    onCleanup(light.destroy);
  });

  onCleanup(jellyfin.subscribe(setSession));

  async function runAction(action: () => Promise<unknown>): Promise<void> {
    setErrorMessage('');
    setIsBusy(true);
    try {
      await action();
    } catch (error) {
      if (!(error instanceof JellyfinError)) setErrorMessage('Something went wrong. Try again.');
      else if (error.kind !== 'cancelled') setErrorMessage(error.message);
    } finally {
      setIsBusy(false);
    }
  }

  onMount(async () => {
    await runAction(() => jellyfin.restoreSession());
    setIsRestoring(false);
  });

  const getCode = () => runAction(async () => {
    currentAttempt = await jellyfin.startQuickConnect();
    // Waiting for approval can take minutes, so it must not keep the screen busy.
    const { approval } = currentAttempt;
    void runAction(() => approval);
  });

  const connect = (address: string) => runAction(async () => {
    await jellyfin.connectToServer(address);
    navigator.reset();
  });

  const openServerSettings = () => {
    currentAttempt?.cancel();
    setErrorMessage('');
    navigator.push({ name: 'server' });
  };

  // Signing out or changing server leaves no library screens to go back to.
  createEffect((wasSignedIn: boolean) => {
    const isSignedIn = session().status === 'signedIn';
    if (wasSignedIn && !isSignedIn) navigator.reset();
    if (!isSignedIn) {
      setHomeReady(false);
      setIntro(config.light.enabled ? 'loading' : 'done');
    }
    return isSignedIn;
  }, false);

  const screenOfType = <Name extends ReturnType<typeof navigator.current>['name']>(name: Name) => {
    const screen = navigator.current();
    return screen.name === name
      ? (screen as Extract<ReturnType<typeof navigator.current>, { name: Name }>)
      : undefined;
  };

  const server = () => {
    const current = session();
    return current.status === 'needsServer' ? undefined : current.server;
  };
  const code = () => {
    const current = session();
    return current.status === 'awaitingApproval' ? current.code : undefined;
  };
  const userName = () => {
    const current = session();
    return current.status === 'signedIn' ? current.user.name : '';
  };

  createEffect(() => {
    const screen = navigator.current();
    setIsNavOpen(false);
    if (session().status !== 'signedIn' || screen.name !== 'library' || loadingHome()) return;
    const remembered = navigator.rememberedFocusKey();
    const observer = new MutationObserver(focusScreen);
    function focusScreen() {
      const content = document.querySelector('.screen-content');
      if (!content || document.querySelector('[role="dialog"]')) return;
      // An arriving resource must not replace focus the viewer has already moved.
      if (content.contains(document.activeElement)) { observer.disconnect(); return; }
      const controls = Array.from(content.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'));
      const restored = controls.find((control) => control.dataset.focusKey === remembered);
      if (!restored && content.querySelector('[role="status"]')) return;
      const target = restored ?? (screen.name === 'library' && screen.section === 'search'
        ? content.querySelector<HTMLElement>('.keyboard button') : content.querySelector<HTMLElement>('.poster')) ?? controls[0];
      if (!target) return;
      observer.disconnect();
      // Entrance transforms are visual; do not scroll the page toward their temporary positions.
      if (intro() === 'entering') target.focus({ preventScroll: true });
      else focusAndScroll(target);
    }
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(focusScreen);
    onCleanup(() => { observer.disconnect(); window.clearTimeout(timer); });
  });

  return (
    <main data-intro={intro()} style={{ '--intro-duration': `${Math.max(0, config.splashTransitionMilliseconds)}ms` }}
      classList={{ thumb: config.imageStyle === 'thumb', 'tv-layout': session().status === 'signedIn' && navigator.current().name !== 'player', 'auth-layout': config.light.enabled && authMode(), restoring: isRestoring(), 'intro-loading': loadingHome(), 'intro-entering': intro() === 'entering' }}>
      <Show when={showBrand()}><BrandWordmark mode={brandMode()} /></Show>
      <Show when={!isRestoring()} fallback={<p>Loading…</p>}>
        <Show when={session().status === 'signedIn' && navigator.current().name !== 'player' && navigator.current().name !== 'server'}>
          <div class="browse-chrome" inert={loadingHome()} data-light-hidden={loadingHome() ? '' : undefined}>
          <StatusPanel serverName={server()?.name ?? ''} />
          <nav class="sidebar" classList={{ expanded: isNavOpen(), 'bb-glass': config.light.enabled }} aria-label="Main navigation"
            data-light="translucent" data-light-tint="#7fb0ff" data-light-transmit="0.5" data-light-diffuse="0.9"
            onFocusIn={() => setIsNavOpen(true)} onFocusOut={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsNavOpen(false);
            }}>
            <For each={sections}>{(section) => <button class="secondary" data-light="receives" data-focus-key={`nav-${section.id}`}
              aria-label={section.label} aria-current={navigator.section() === section.id ? 'page' : undefined}
              onClick={() => navigator.selectSection(section.id)}>
              <Icon name={section.icon} /><span>{section.label}</span>
            </button>}</For>
          </nav>
          </div>
        </Show>
        <div class="view-content" classList={{ 'browse-content': session().status === 'signedIn' && navigator.current().name !== 'player' && navigator.current().name !== 'server' }}
          inert={loadingHome()} data-light-hidden={loadingHome() ? '' : undefined}>
        <Switch>
          <Match when={screenOfType('server') || !server()}>
            <ServerScreen initialAddress={server()?.url ?? ''} isBusy={isBusy()} onConnect={connect} />
          </Match>
          <Match when={session().status === 'signedIn' && screenOfType('player')} keyed>
            {(screen) => <PlayerScreen jellyfin={jellyfin} movie={screen} onClose={navigator.back} />}
          </Match>
          <Match when={session().status === 'signedIn' && screenOfType('details')} keyed>
            {(screen) => <DetailsScreen jellyfin={jellyfin} navigator={navigator} itemId={screen.itemId} />}
          </Match>
          <Match when={session().status === 'signedIn'}>
            <LibraryScreen jellyfin={jellyfin} navigator={navigator} section={navigator.section()}
              onHomeReady={setHomeReady}
              userName={userName()} serverName={server()?.name ?? ''} onSignOut={() => setConfirmation('signOut')} />
          </Match>
          <Match when={session().status === 'serverUnreachable'}>
            <h1>Can't reach {server()?.name}</h1>
            <p>Check that the server is on, then try again.</p>
            <button ref={(element) => window.setTimeout(() => element.focus())} disabled={isBusy()} onClick={() => runAction(() => jellyfin.restoreSession())}>Try again</button>
            <button class="secondary" onClick={openServerSettings}>Change server</button>
          </Match>
          <Match when={server()}>
            <SignInScreen serverName={server()!.name} code={code()} isBusy={isBusy()} onGetCode={getCode}
              onCancel={() => currentAttempt?.cancel()} onChangeServer={openServerSettings} />
          </Match>
        </Switch>
        </div>
      </Show>
      <p class="error" role="alert">{errorMessage()}</p>
      <Show when={confirmation()} keyed>{(action) => <ConfirmModal
        title={action === 'signOut' ? 'Sign out?' : 'Exit Jellyfin TV?'}
        message={action === 'signOut' ? 'You will need to sign in again to watch your library.' : 'Are you sure you want to leave the app?'}
        confirmLabel={action === 'signOut' ? 'Sign out' : 'Exit app'}
        onCancel={() => setConfirmation(undefined)} onConfirm={() => {
          setConfirmation(undefined);
          if (action === 'signOut') void runAction(() => jellyfin.signOut());
          else navigator.exit();
        }} />}</Show>
    </main>
  );
}
