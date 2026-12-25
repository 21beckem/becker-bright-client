import type { createJellyfinCore, PlaybackSession } from '@jellyfin-tv/core';
import Hls from 'hls.js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { config } from '../config';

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
  const [isOverlayOpen, setIsOverlayOpen] = createSignal(true);
  const [isPaused, setIsPaused] = createSignal(false);
  const [position, setPosition] = createSignal(props.movie.resumeSeconds);
  const [duration, setDuration] = createSignal(0);
  const [seekNotice, setSeekNotice] = createSignal('');
  let overlayTimer: number | undefined;
  let noticeTimer: number | undefined;
  let playButton: HTMLButtonElement | undefined;

  /** Hides the controls after the timeout, unless the video is paused. */
  function restartOverlayTimer(): void {
    window.clearTimeout(overlayTimer);
    overlayTimer = window.setTimeout(() => {
      if (!video.paused) setIsOverlayOpen(false);
    }, config.playerOverlayTimeoutMilliseconds);
  }

  function openOverlay(): void {
    if (!isOverlayOpen()) {
      setIsOverlayOpen(true);
      window.setTimeout(() => playButton?.focus());
    }
    restartOverlayTimer();
  }

  function pause(): void {
    video.pause();
    openOverlay();
  }

  function resume(): void {
    void video.play();
    window.clearTimeout(overlayTimer);
    setIsOverlayOpen(false);
  }

  function seek(direction: 1 | -1): void {
    video.currentTime = Math.max(0, video.currentTime + direction * config.seekSeconds);
    if (isOverlayOpen()) return restartOverlayTimer();
    setSeekNotice(direction > 0 ? `» ${config.seekSeconds} seconds` : `« ${config.seekSeconds} seconds`);
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => setSeekNotice(''), 1200);
  }

  function formatTime(totalSeconds: number): string {
    const whole = Math.floor(totalSeconds);
    const pad = (value: number) => String(value).padStart(2, '0');
    const hours = Math.floor(whole / 3600);
    return `${hours ? `${hours}:` : ''}${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`;
  }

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
    const isSelect = event.key === 'Enter' || event.key === ' ';
    if (event.keyCode === 415) resume(); // remote Play
    else if (event.keyCode === 19) pause(); // remote Pause
    else if (isOverlayOpen()) {
      restartOverlayTimer();
      // A focused button handles Select itself.
      if (!isSelect || document.activeElement instanceof HTMLButtonElement) return;
      video.paused ? resume() : pause();
    } else if (event.key === 'ArrowLeft') seek(-1);
    else if (event.key === 'ArrowRight') seek(1);
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') openOverlay();
    else if (isSelect) pause();
    else return;
    event.preventDefault();
  }

  const reportProgress = () => void playback?.reportProgress(lastPositionSeconds, video.paused);

  onMount(() => {
    window.setTimeout(() => playButton?.focus());
    window.addEventListener('keydown', handleKey);
    const progressTimer = window.setInterval(reportProgress, PROGRESS_INTERVAL_MILLISECONDS);
    void load(true);
    onCleanup(() => {
      isClosed = true;
      window.removeEventListener('keydown', handleKey);
      window.clearInterval(progressTimer);
      window.clearTimeout(overlayTimer);
      window.clearTimeout(noticeTimer);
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
    <div class="player" classList={{ 'overlay-open': isOverlayOpen() }} onMouseMove={openOverlay}>
      <video ref={video} onError={handleVideoError} onEnded={() => props.onClose()}
        onPlaying={restartOverlayTimer}
        onPlay={() => setIsPaused(false)}
        onPause={() => { setIsPaused(true); reportProgress(); }}
        onDurationChange={() => setDuration(Number.isFinite(video.duration) ? video.duration : 0)}
        onClick={() => (video.paused ? resume() : pause())}
        onTimeUpdate={() => {
          if (video.currentTime > 0) lastPositionSeconds = video.currentTime;
          setPosition(video.currentTime);
        }} />
      <div class="notice" role="status">{seekNotice()}</div>
      <Show when={isOverlayOpen()}>
        <header>
          <button class="secondary" onClick={() => props.onClose()}>Exit</button>
          <span>{props.movie.title}: {status()}</span>
        </header>
        <footer>
          <progress max={duration() || 1} value={position()} />
          <p>{formatTime(position())} / {formatTime(duration())}</p>
          <button class="secondary" onClick={() => seek(-1)}>« {config.seekSeconds}s</button>
          <button ref={playButton} onClick={() => (video.paused ? resume() : pause())}>
            {isPaused() ? 'Play' : 'Pause'}
          </button>
          <button class="secondary" onClick={() => seek(1)}>{config.seekSeconds}s »</button>
        </footer>
      </Show>
    </div>
  );
}
