import { createJellyfinCore, JellyfinError, QuickConnectAttempt, SessionState } from '@jellyfin-tv/core';
import { createEffect, createSignal, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { createBrowserPlatform } from './platform/browserPlatform';
import { config } from './config';
import { createNavigator } from './navigator';
import { DetailsScreen } from './screens/DetailsScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { ServerScreen } from './screens/ServerScreen';
import { SignInScreen } from './screens/SignInScreen';

export function App() {
  const jellyfin = createJellyfinCore(createBrowserPlatform(), { imageStyle: config.imageStyle });
  const [session, setSession] = createSignal<SessionState>(jellyfin.getState());
  const [isRestoring, setIsRestoring] = createSignal(true);
  const [isBusy, setIsBusy] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');
  const navigator = createNavigator();
  let currentAttempt: QuickConnectAttempt | undefined;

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

  return (
    <main classList={{ thumb: config.imageStyle === 'thumb' }}>
      <Show when={!isRestoring()} fallback={<p>Loading…</p>}>
        <Switch>
          <Match when={screenOfType('server') || !server()}>
            <ServerScreen initialAddress={server()?.url ?? ''} isBusy={isBusy()} onConnect={connect}
              onBack={server() ? navigator.back : undefined} />
          </Match>
          <Match when={session().status === 'signedIn' && screenOfType('player')} keyed>
            {(screen) => <PlayerScreen jellyfin={jellyfin} movie={screen} onClose={navigator.back} />}
          </Match>
          <Match when={session().status === 'signedIn' && screenOfType('details')} keyed>
            {(screen) => <DetailsScreen jellyfin={jellyfin} navigator={navigator} itemId={screen.itemId} />}
          </Match>
          <Match when={session().status === 'signedIn'}>
            <h1>Welcome, {userName()}</h1>
            <LibraryScreen jellyfin={jellyfin} navigator={navigator} />
            <button class="secondary" onClick={() => runAction(() => jellyfin.signOut())}>Sign out</button>
          </Match>
          <Match when={session().status === 'serverUnreachable'}>
            <h1>Can’t reach {server()?.name}</h1>
            <p>Check that the server is on, then try again.</p>
            <button ref={(element) => window.setTimeout(() => element.focus())} disabled={isBusy()} onClick={() => runAction(() => jellyfin.restoreSession())}>Try again</button>
            <button class="secondary" onClick={openServerSettings}>Change server</button>
          </Match>
          <Match when={server()}>
            <SignInScreen serverName={server()!.name} code={code()} isBusy={isBusy()} onGetCode={getCode}
              onCancel={() => currentAttempt?.cancel()} onChangeServer={openServerSettings} />
          </Match>
        </Switch>
      </Show>
      <p class="error" role="alert">{errorMessage()}</p>
    </main>
  );
}
