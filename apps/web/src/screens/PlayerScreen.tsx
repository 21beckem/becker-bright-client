import type { createJellyfinCore, PlaybackSession } from '@jellyfin-tv/core';
import Hls from 'hls.js';
import { createSignal, onCleanup, onMount } from 'solid-js';

const PROGRESS_INTERVAL_MILLISECONDS = 10000;

export function PlayerScreen(props: {
  jellyfin: ReturnType<typeof createJellyfinCore>;
  movie: { id: string; title: string; resumeSeconds: number };
  onClose(): void;
}) {
  let video!: HTMLVideoElement;
  let playback: PlaybackSession | undefined;
  let hls: Hls | undefined;
  let isClosed = false;
  let lastPositionSeconds = props.movie.resumeSeconds;
  const [status, setStatus] = createSignal('Loading…');

  async function load(allowDirectPlay: boolean): Promise<void> {
    try {
      const prepared = await props.jellyfin.playback.prepare(props.movie.id, {
        startSeconds: lastPositionSeconds, allowDirectPlay,
      });
      if (isClosed) return void prepared.stop(lastPositionSeconds);
      playback = prepared;
      setStatus(prepared.method === 'directPlay' ? 'Direct play' : 'Converted by server');
      if (prepared.method === 'serverConverted') window.setTimeout(() => void showConversion(prepared), 5000);
      video.onloadedmetadata = () => { video.currentTime = prepared.startSeconds; };
      if (prepared.delivery === 'hls' && Hls.isSupported()) {
        hls = new Hls({ startPosition: prepared.startSeconds });
        hls.on(Hls.Events.ERROR, (_event, data) => { if (data.fatal) setStatus(`Playback failed: ${data.details}`); });
        hls.loadSource(prepared.url);
        hls.attachMedia(video);
      } else {
        video.src = prepared.url;
      }
      void prepared.reportStarted();
      video.play().catch(() => setStatus('Press OK to play'));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Playback failed');
    }
  }

  async function showConversion(prepared: PlaybackSession): Promise<void> {
    const conversion = await prepared.getConversionStatus().catch(() => undefined);
    if (!conversion || isClosed) return;
    const describe = (isOriginal: boolean) => (isOriginal ? 'original' : 'converted');
    setStatus(`Video: ${describe(conversion.isVideoOriginal)}. Audio: ${describe(conversion.isAudioOriginal)}.`);
  }

  function handleVideoError(): void {
    // The device claimed it could play the original but could not, so ask for a stream.
    if (playback?.method !== 'directPlay') {
      setStatus('This video could not be played');
      return;
    }
    void playback.stop(lastPositionSeconds);
    playback = undefined;
    void load(false);
  }

  function handleKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft') video.currentTime -= 10;
    else if (event.key === 'ArrowRight') video.currentTime += 10;
    else if (event.key === 'Enter' || event.key === ' ') video.paused ? void video.play() : video.pause();
    else return;
    event.preventDefault();
  }

  const reportProgress = () => void playback?.reportProgress(lastPositionSeconds, video.paused);

  onMount(() => {
    // Without this, the Enter that opened the player could also pause it.
    (document.activeElement as HTMLElement | null)?.blur();
    window.addEventListener('keydown', handleKey);
    const progressTimer = window.setInterval(reportProgress, PROGRESS_INTERVAL_MILLISECONDS);
    void load(true);
    onCleanup(() => {
      isClosed = true;
      window.removeEventListener('keydown', handleKey);
      window.clearInterval(progressTimer);
      void playback?.stop(lastPositionSeconds);
      playback = undefined;
      hls?.destroy();
      // A removed video element can keep playing sound unless it is emptied.
      video.pause();
      video.removeAttribute('src');
      video.load();
    });
  });

  return (
    <div class="player">
      <video ref={video} onError={handleVideoError} onPause={reportProgress} onEnded={() => props.onClose()}
        onClick={() => (video.paused ? void video.play() : video.pause())}
        onTimeUpdate={() => { if (video.currentTime > 0) lastPositionSeconds = video.currentTime; }} />
      <p>{props.movie.title}: {status()}</p>
      <button class="secondary" onClick={() => props.onClose()}>Back</button>
    </div>
  );
}
