import { createApiClient } from './apiClient';
import { JellyfinError } from './errors';
import { createMediaServices, ImageStyle, SignedInContext } from './media';
import { Platform } from './platform';
import * as schemas from './schemas';
import { normalizeServerUrl } from './serverUrl';
import { booleanValue, parseJson } from './validation';

export * from './errors';
export type { ImageStyle, LibrarySort, LibraryType, MediaItem, PlaybackSession } from './media';
export * from './platform';

export interface Server { url: string; name: string }
export interface User { id: string; name: string }

export type SessionState =
  | { status: 'needsServer' }
  | { status: 'serverUnreachable'; server: Server }
  | { status: 'signedOut'; server: Server }
  | { status: 'awaitingApproval'; server: Server; code: string }
  | { status: 'signedIn'; server: Server; user: User };

export interface QuickConnectAttempt {
  code: string;
  approval: Promise<User>;
  cancel(): void;
}

const STORAGE_KEY = 'jellyfin-session';
const POLL_INTERVAL_MILLISECONDS = 3000;
const MAXIMUM_CONSECUTIVE_POLL_FAILURES = 5;

export function createJellyfinCore(platform: Platform, options: { imageStyle?: ImageStyle } = {}) {
  const api = createApiClient(platform);
  const listeners = new Set<(state: SessionState) => void>();
  let state: SessionState = { status: 'needsServer' };
  let session: schemas.StoredSession | undefined;
  // Each new user action gets a number. Results from older actions are discarded.
  let latestActionNumber = 0;
  let wakeCurrentPoll: (() => void) | undefined;

  function setState(newState: SessionState): void {
    state = newState;
    listeners.forEach((listener) => {
      try { listener(state); } catch { platform.logger.warn('A state listener threw'); }
    });
  }

  function beginAction(): number {
    wakeCurrentPoll?.();
    return ++latestActionNumber;
  }

  function assertStillCurrent(actionNumber: number): void {
    if (actionNumber !== latestActionNumber) throw new JellyfinError('cancelled', 'Replaced by a newer action');
  }

  async function saveSession(newSession: schemas.StoredSession): Promise<void> {
    session = newSession;
    await platform.storage.write(STORAGE_KEY, JSON.stringify(newSession));
  }

  function requireSession(): schemas.StoredSession {
    if (!session) throw new JellyfinError('notConnected', 'Set a server address first');
    return session;
  }

  const serverOf = (stored: schemas.StoredSession): Server => ({ url: stored.serverUrl, name: stored.serverName });
  const toUser = (dto: { Id: string; Name: string }): User => ({ id: dto.Id, name: dto.Name });

  async function restoreSession(): Promise<void> {
    const actionNumber = beginAction();
    const storedText = await platform.storage.read(STORAGE_KEY);
    assertStillCurrent(actionNumber);
    if (storedText === undefined) return setState({ status: 'needsServer' });

    let stored: schemas.StoredSession;
    try {
      stored = parseJson(storedText, schemas.storedSession, STORAGE_KEY);
    } catch {
      platform.logger.warn('Ignoring a damaged saved session');
      return setState({ status: 'needsServer' });
    }
    session = stored;
    const server = serverOf(stored);
    if (!stored.accessToken) return setState({ status: 'signedOut', server });

    try {
      const currentUser = await api.requestValidated(
        { method: 'GET', serverUrl: server.url, path: '/Users/Me', accessToken: stored.accessToken },
        schemas.user,
      );
      assertStillCurrent(actionNumber);
      setState({ status: 'signedIn', server, user: toUser(currentUser) });
    } catch (error) {
      assertStillCurrent(actionNumber);
      if (error instanceof JellyfinError && error.httpStatus === 401) {
        await saveSession({ ...stored, accessToken: undefined });
        setState({ status: 'signedOut', server });
      } else {
        // Keep the token: the server may only be offline for now.
        setState({ status: 'serverUnreachable', server });
      }
    }
  }

  /** Checks the server before saving it. A failed check changes nothing that is saved. */
  async function connectToServer(typedAddress: string): Promise<void> {
    const serverUrl = normalizeServerUrl(typedAddress);
    const actionNumber = beginAction();
    if (state.status === 'awaitingApproval') setState({ status: 'signedOut', server: state.server });

    const info = await api.requestValidated(
      { method: 'GET', serverUrl, path: '/System/Info/Public' }, schemas.publicServerInfo);
    const quickConnectEnabled = await api.requestValidated(
      { method: 'GET', serverUrl, path: '/QuickConnect/Enabled' }, booleanValue);
    assertStillCurrent(actionNumber);
    if (!quickConnectEnabled) {
      throw new JellyfinError('quickConnectDisabled', 'Quick Connect is turned off on this server');
    }
    if (session?.serverUrl === serverUrl && state.status === 'signedIn') return;

    await saveSession({ serverUrl, serverName: info.ServerName, accessToken: undefined });
    assertStillCurrent(actionNumber);
    setState({ status: 'signedOut', server: { url: serverUrl, name: info.ServerName } });
  }

  function pauseBetweenPolls(): Promise<void> {
    return new Promise((resolve) => {
      const cancel = platform.timers.schedule(resolve, POLL_INTERVAL_MILLISECONDS);
      wakeCurrentPoll = () => { cancel(); resolve(); };
    });
  }

  async function waitForApproval(serverUrl: string, secret: string, actionNumber: number): Promise<User> {
    let consecutiveFailures = 0;
    for (;;) {
      await pauseBetweenPolls();
      assertStillCurrent(actionNumber);
      try {
        const poll = await api.requestValidated(
          { method: 'GET', serverUrl, path: '/QuickConnect/Connect', query: { secret } },
          schemas.quickConnectRequest,
        );
        consecutiveFailures = 0;
        if (poll.Authenticated) break;
      } catch (error) {
        assertStillCurrent(actionNumber);
        if (!(error instanceof JellyfinError)) throw error;
        if (error.httpStatus === 404) throw new JellyfinError('quickConnectExpired', 'The code expired');
        const temporary = error.kind === 'network' || error.kind === 'timeout';
        if (!temporary || ++consecutiveFailures >= MAXIMUM_CONSECUTIVE_POLL_FAILURES) throw error;
      }
    }
    assertStillCurrent(actionNumber);
    const result = await api.requestValidated(
      { method: 'POST', serverUrl, path: '/Users/AuthenticateWithQuickConnect', body: { Secret: secret } },
      schemas.authenticationResult,
    );
    assertStillCurrent(actionNumber);
    const current = requireSession();
    await saveSession({ ...current, accessToken: result.AccessToken });
    assertStillCurrent(actionNumber);
    const signedInUser = toUser(result.User);
    setState({ status: 'signedIn', server: serverOf(current), user: signedInUser });
    return signedInUser;
  }

  async function startQuickConnect(): Promise<QuickConnectAttempt> {
    const current = requireSession();
    const server = serverOf(current);
    const actionNumber = beginAction();
    const request = await api.requestValidated(
      { method: 'POST', serverUrl: server.url, path: '/QuickConnect/Initiate' },
      schemas.quickConnectRequest,
    );
    assertStillCurrent(actionNumber);
    setState({ status: 'awaitingApproval', server, code: request.Code });

    const approval = waitForApproval(server.url, request.Secret, actionNumber).catch((error: unknown) => {
      if (actionNumber === latestActionNumber) setState({ status: 'signedOut', server });
      throw error;
    });
    approval.catch(() => undefined); // A cancelled attempt nobody awaits is not an unhandled error.

    return {
      code: request.Code,
      approval,
      cancel() {
        if (actionNumber !== latestActionNumber) return;
        beginAction();
        setState({ status: 'signedOut', server });
      },
    };
  }

  async function signOut(): Promise<void> {
    const current = requireSession();
    beginAction();
    await saveSession({ ...current, accessToken: undefined });
    setState({ status: 'signedOut', server: serverOf(current) });
    if (current.accessToken) {
      await api
        .requestIgnoringBody({
          method: 'POST', serverUrl: current.serverUrl, path: '/Sessions/Logout', accessToken: current.accessToken,
        })
        .catch(() => platform.logger.warn('The server was not told about the sign-out'));
    }
  }

  function requireSignedIn(): SignedInContext {
    const current = requireSession();
    if (state.status !== 'signedIn' || !current.accessToken) {
      throw new JellyfinError('notConnected', 'Sign in first');
    }
    return { serverUrl: current.serverUrl, accessToken: current.accessToken, userId: state.user.id };
  }

  return {
    ...createMediaServices(platform, requireSignedIn, options.imageStyle ?? 'portrait'),
    getState: (): SessionState => state,
    subscribe(listener: (state: SessionState) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    restoreSession,
    connectToServer,
    startQuickConnect,
    signOut,
  };
}
