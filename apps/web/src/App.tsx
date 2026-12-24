import { createJellyfinCore, JellyfinError, Movie, QuickConnectAttempt, SessionState } from '@jellyfin-tv/core';
import { createSignal, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { createBrowserPlatform } from './platform/browserPlatform';
import { LibraryScreen } from './screens/LibraryScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { ServerScreen } from './screens/ServerScreen';
import { SignInScreen } from './screens/SignInScreen';

export function App() {
  const jellyfin = createJellyfinCore(createBrowserPlatform());
  const [session, setSession] = createSignal<SessionState>(jellyfin.getState());
  const [isRestoring, setIsRestoring] = createSignal(true);
  const [isBusy, setIsBusy] = createSignal(false);
  const [isChangingServer, setIsChangingServer] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');
  const [playingMovie, setPlayingMovie] = createSignal<Movie>();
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
    setIsChangingServer(false);
  });

  const openServerSettings = () => {
    currentAttempt?.cancel();
    setErrorMessage('');
    setIsChangingServer(true);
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
    <main>
      <Show when={!isRestoring()} fallback={<p>Loading…</p>}>
        <Switch>
          <Match when={isChangingServer() || !server()}>
            <ServerScreen initialAddress={server()?.url ?? ''} isBusy={isBusy()} onConnect={connect}
              onBack={server() ? () => setIsChangingServer(false) : undefined} />
          </Match>
          <Match when={session().status === 'signedIn' && playingMovie()}>
            <PlayerScreen jellyfin={jellyfin} movie={playingMovie()!} onClose={() => setPlayingMovie(undefined)} />
          </Match>
          <Match when={session().status === 'signedIn'}>
            <h1>Welcome, {userName()}</h1>
            <LibraryScreen jellyfin={jellyfin} onPlay={setPlayingMovie} />
            <button class="secondary" onClick={() => runAction(() => jellyfin.signOut())}>Sign out</button>
          </Match>
          <Match when={session().status === 'serverUnreachable'}>
            <h1>Can’t reach {server()?.name}</h1>
            <p>Check that the server is on, then try again.</p>
            <button disabled={isBusy()} onClick={() => runAction(() => jellyfin.restoreSession())}>Try again</button>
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
