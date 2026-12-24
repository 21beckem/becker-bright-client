import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJellyfinCore, Platform } from '../src';
import { listSkippingInvalidItems, stringValue } from '../src/validation';

type Reply = { status?: number; body?: unknown } | 'offline';

/** Behaves like Roku where it matters: failures are plain objects, not Errors. */
function fakePlatform(replies: Record<string, Reply>, saved = new Map<string, string>()): Platform {
  return {
    playbackCapabilities: () => ({ directPlay: [], streaming: { videoCodecs: ['h264'], audioCodecs: ['aac'] } }),
    http: {
      send({ url }) {
        const path = url.replace('https://media.test', '').split('?')[0] ?? '';
        const reply = replies[path] ?? 'offline';
        return {
          response: reply === 'offline'
            ? Promise.reject({ name: 'DataError', message: 'offline' })
            : Promise.resolve({ status: reply.status ?? 200, bodyText: JSON.stringify(reply.body) ?? '' }),
          abort() {},
        };
      },
    },
    storage: {
      read: async (key) => saved.get(key),
      write: async (key, value) => { saved.set(key, value); },
    },
    timers: {
      schedule(callback, delay) {
        // Polls run at once; request timeouts stay long enough never to fire.
        const timer = setTimeout(callback, delay === 3000 ? 1 : delay);
        return () => clearTimeout(timer);
      },
    },
    device: { clientName: 'Test', clientVersion: '1', deviceName: 'Fake Roku', deviceId: 'abc' },
    logger: { warn() {} },
  };
}

const goodServer: Record<string, Reply> = {
  '/System/Info/Public': { body: { Id: 's', ServerName: 'Home', Version: '12.0' } },
  '/QuickConnect/Enabled': { body: true },
  '/QuickConnect/Initiate': { body: { Secret: 'x', Code: '123456', Authenticated: false } },
  '/QuickConnect/Connect': { body: { Secret: 'x', Code: '123456', Authenticated: true } },
  '/Users/AuthenticateWithQuickConnect': { body: { AccessToken: 't', User: { Id: 'u', Name: 'Sam' } } },
};

test('connects and signs in with a code', async () => {
  const core = createJellyfinCore(fakePlatform(goodServer));
  await core.connectToServer(' media.test/ ');
  const attempt = await core.startQuickConnect();
  assert.equal(attempt.code, '123456');
  assert.equal((await attempt.approval).name, 'Sam');
  assert.equal(core.getState().status, 'signedIn');
});

test('cancel stops the attempt', async () => {
  const core = createJellyfinCore(fakePlatform(goodServer));
  await core.connectToServer('media.test');
  const attempt = await core.startQuickConnect();
  attempt.cancel();
  await assert.rejects(attempt.approval, { kind: 'cancelled' });
  assert.equal(core.getState().status, 'signedOut');
});

test('rejects a wrongly shaped response and saves nothing', async () => {
  const saved = new Map<string, string>();
  const replies = { ...goodServer, '/System/Info/Public': { body: { Id: 5 } } };
  const core = createJellyfinCore(fakePlatform(replies, saved));
  await assert.rejects(core.connectToServer('media.test'), { kind: 'invalidResponse' });
  assert.equal(saved.size, 0);
});

test('a rejected token signs out; an offline server keeps the token', async () => {
  const stored = JSON.stringify({ serverUrl: 'https://media.test', serverName: 'Home', accessToken: 't' });
  for (const [reply, status, keepsToken] of [
    [{ status: 401 }, 'signedOut', false],
    ['offline', 'serverUnreachable', true],
  ] as const) {
    const saved = new Map([['jellyfin-session', stored]]);
    const core = createJellyfinCore(fakePlatform({ '/Users/Me': reply }, saved));
    await core.restoreSession();
    assert.equal(core.getState().status, status);
    assert.equal(saved.get('jellyfin-session')?.includes('accessToken'), keepsToken);
  }
});

test('lists skip bad items', () => {
  const skipped: string[] = [];
  const validator = listSkippingInvalidItems(stringValue, (reason) => skipped.push(reason));
  assert.deepEqual(validator(['a', 2, 'b'], 'items'), ['a', 'b']);
  assert.equal(skipped.length, 1);
});

test('prefers the original file and falls back to the server stream', async () => {
  const source = { Id: 'm', SupportsDirectPlay: true, TranscodingUrl: '/videos/1/master.m3u8?TranscodeReasons=ContainerNotSupported' };
  const core = createJellyfinCore(fakePlatform({
    ...goodServer, '/Items/1/PlaybackInfo': { body: { PlaySessionId: 'p', MediaSources: [source] } },
  }));
  await core.connectToServer('media.test');
  await (await core.startQuickConnect()).approval;
  assert.equal((await core.playback.prepare('1')).method, 'directPlay');
  const fallback = await core.playback.prepare('1', { allowDirectPlay: false });
  assert.equal(fallback.delivery, 'hls');
  assert.equal(fallback.conversionReasons, 'ContainerNotSupported');
  assert.match(fallback.url, /ApiKey=t$/);
});
