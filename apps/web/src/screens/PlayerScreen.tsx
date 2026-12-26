import { Icon } from "../components/Icon";
import type { createJellyfinCore, PlaybackSession } from '@jellyfin-tv/core';
import Hls from 'hls.js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { config } from '../config';
import { readStored, writeStored } from '../platform/browserPlatform';
import { Scrubber } from './Scrubber';

const PROGRESS_INTERVAL_MILLISECONDS = 10000;
const SUBTITLE_PREFERENCE_KEY = 'jellyfin-subtitles-enabled';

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
  const [isBuffering, setIsBuffering] = createSignal(true);
  let hasStarted = false;
  const [isScrubbing, setIsScrubbing] = createSignal(false);
  const [previewFrames, setPreviewFrames] = createSignal<Awaited<ReturnType<PlaybackSession['getPreviewFrames']>>>();
  const [subtitlesEnabled, setSubtitlesEnabled] = createSignal(readStored(SUBTITLE_PREFERENCE_KEY) === 'true');
  const [hasSubtitles, setHasSubtitles] = createSignal(false);
  const [isChangingSubtitles, setIsChangingSubtitles] = createSignal(false);
  const [position, setPosition] = createSignal(props.movie.resumeSeconds);
  const [duration, setDuration] = createSignal(0);
  const [seekNotice, setSeekNotice] = createSignal<1 | -1>();
  let overlayTimer: number | undefined;
  let noticeTimer: number | undefined;
  let playButton: HTMLButtonElement | undefined;

  /** Hides the controls after the timeout, unless the video is paused. */
  function closeOverlay(): void {
    // A removed/hidden timeline must never receive the next remote key.
    video.focus({ preventScroll: true });
    setIsScrubbing(false);
    setIsOverlayOpen(false);
  }

  function restartOverlayTimer(): void {
    window.clearTimeout(overlayTimer);
    if (!hasStarted || isBuffering() || video.paused || isScrubbing()) return;
    overlayTimer = window.setTimeout(() => {
      if (!video.paused && !isBuffering() && !isScrubbing()) closeOverlay();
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
    void video.play().catch(() => playbackFailed('Press OK to play'));
    openOverlay();
  }

  function buffering(): void {
    if (isClosed) return;
    setIsBuffering(true);
    window.clearTimeout(overlayTimer);
  }

  function playbackFailed(message: string): void {
    setIsBuffering(false);
    setStatus(message);
    window.clearTimeout(overlayTimer);
    setIsOverlayOpen(true);
  }

  function seek(direction: 1 | -1): void {
    if (!hasStarted) return;
    video.currentTime = Math.max(0, video.currentTime + direction * config.seekSeconds);
    if (isOverlayOpen()) return restartOverlayTimer();
    setSeekNotice(direction);
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => setSeekNotice(undefined), 1200);
  }

  function formatTime(totalSeconds: number): string {
    const whole = Math.floor(totalSeconds);
    const pad = (value: number) => String(value).padStart(2, '0');
    const hours = Math.floor(whole / 3600);
    return `${hours ? `${hours}:` : ''}${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`;
  }

  async function load(allowDirectPlay: boolean): Promise<void> {
    buffering();
    hasStarted = false;
    setIsOverlayOpen(true);
    try {
      const prepared = await props.jellyfin.playback.prepare(props.movie.id, {
        startSeconds: lastPositionSeconds, allowDirectPlay,
        subtitlesEnabled: subtitlesEnabled(),
      });
      if (isClosed) return void prepared.stop(lastPositionSeconds);
      playback = prepared;
      setPreviewFrames(undefined);
      void prepared.getPreviewFrames().then((frames) => {
        if (!isClosed && playback === prepared) setPreviewFrames(() => frames);
      }).catch(() => {});
      setHasSubtitles(prepared.hasSubtitles);
      setStatus(prepared.method === 'directPlay' ? 'Direct play' : 'Converted by server');
      if (prepared.method === 'serverConverted') window.setTimeout(() => void showConversion(prepared), 5000);
      video.onloadedmetadata = () => { video.currentTime = prepared.startSeconds; disableNativeSubtitles(); };
      if (prepared.delivery === 'hls' && Hls.isSupported()) {
        hls = new Hls({ startPosition: prepared.startSeconds, enableWebVTT: false, enableIMSC1: false, enableCEA708Captions: false });
        hls.subtitleDisplay = false;
        hls.on(Hls.Events.ERROR, (_event, data) => { if (data.fatal) playbackFailed(`Playback failed: ${data.details}`); });
        hls.loadSource(prepared.url);
        hls.attachMedia(video);
      } else {
        video.src = prepared.url;
      }
      void prepared.reportStarted();
      video.play().catch(() => { if (!isClosed) playbackFailed('Press OK to play'); });
    } catch (error) {
      if (!isClosed) playbackFailed(error instanceof Error ? error.message : 'Playback failed');
    }
  }

  // Enabled subtitles are rendered by Jellyfin, so native/default tracks always stay off.
  function disableNativeSubtitles(): void {
    for (let index = 0; index < video.textTracks.length; index++) {
      const track = video.textTracks[index];
      if (track.mode !== 'disabled') track.mode = 'disabled';
    }
    if (hls) { hls.subtitleDisplay = false; hls.subtitleTrack = -1; }
  }

  async function toggleSubtitles(): Promise<void> {
    if (isChangingSubtitles() || !playback) return;
    setIsChangingSubtitles(true);
    const enabled = !subtitlesEnabled();
    setSubtitlesEnabled(enabled);
    writeStored(SUBTITLE_PREFERENCE_KEY, String(enabled));
    const previous = playback;
    playback = undefined;
    video.pause();
    hls?.destroy();
    hls = undefined;
    await previous.stop(lastPositionSeconds);
    if (!isClosed) await load(true);
    setIsChangingSubtitles(false);
  }

  async function showConversion(prepared: PlaybackSession): Promise<void> {
    const conversion = await prepared.getConversionStatus().catch(() => undefined);
    if (!conversion || isClosed) return;
    const describe = (isOriginal: boolean) => (isOriginal ? 'original' : 'converted');
    setStatus(`Video: ${describe(conversion.isVideoOriginal)}. Audio: ${describe(conversion.isAudioOriginal)}.`);
  }

  function handleVideoError(): void {
    if (isClosed) return;
    // The device claimed it could play the original but could not, so ask for a stream.
    if (playback?.method !== 'directPlay') {
      playbackFailed('This video could not be played');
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
    video.textTracks.addEventListener('addtrack', disableNativeSubtitles);
    video.textTracks.addEventListener('change', disableNativeSubtitles);
    window.setTimeout(() => playButton?.focus());
    window.addEventListener('keydown', handleKey);
    const progressTimer = window.setInterval(reportProgress, PROGRESS_INTERVAL_MILLISECONDS);
    void load(true);
    onCleanup(() => {
      isClosed = true;
      video.textTracks.removeEventListener('addtrack', disableNativeSubtitles);
      video.textTracks.removeEventListener('change', disableNativeSubtitles);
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
      <video ref={video} tabIndex={-1} onError={handleVideoError} onEnded={() => props.onClose()}
        onLoadStart={buffering} onWaiting={buffering} onSeeking={buffering}
        onStalled={() => { if (video.readyState < 3) buffering(); }}
        onCanPlay={() => { if (video.paused) setIsBuffering(false); }}
        onSeeked={() => { if (video.paused && video.readyState >= 3) setIsBuffering(false); }}
        onPlaying={() => { hasStarted = true; setIsBuffering(false); restartOverlayTimer(); }}
        onPlay={() => setIsPaused(false)}
        onPause={() => { setIsPaused(true); if (!isClosed) openOverlay(); reportProgress(); }}
        onDurationChange={() => setDuration(Number.isFinite(video.duration) ? video.duration : 0)}
        onClick={() => (video.paused ? resume() : pause())}
        onTimeUpdate={() => {
          if (video.currentTime > 0) lastPositionSeconds = video.currentTime;
          setPosition(video.currentTime);
        }} />
      <div class="notice" role="status"><Show when={seekNotice()}>{(direction) => <><Icon name={direction() > 0 ? "rotate-right" : "rotate-left"} /> {config.seekSeconds} seconds</>}</Show></div>
      <Show when={isBuffering()}><div class="buffering" role="status" aria-label="Loading"><Icon name="spinner" spin /></div></Show>
      <Show when={isOverlayOpen()}>
        <header>
          <button class="secondary" onClick={() => props.onClose()} aria-label="Exit">Exit</button>
          <span style="font-size: 1.5em;">{props.movie.title}</span>
        </header>
        <footer>
          <Scrubber position={position()} duration={duration()} frames={previewFrames()}
            onActive={(active) => { setIsScrubbing(active); restartOverlayTimer(); }}
            onCommit={(seconds) => { video.currentTime = seconds; lastPositionSeconds = seconds; setPosition(seconds); reportProgress(); }} />
          <p>{formatTime(position())} / {formatTime(duration())}</p>
          <div class="playback-actions" data-focus-row>
          <button class="secondary" aria-label={`Back ${config.seekSeconds} seconds`} onClick={() => seek(-1)}><Icon name="rotate-left" /> {config.seekSeconds}</button>
          <button ref={playButton} data-default-focus aria-label={isPaused() ? "Play" : "Pause"} onClick={() => (video.paused ? resume() : pause())}>
            <Icon name={isPaused() ? "play" : "pause"} />
          </button>
          <button class="secondary" aria-label={`Forward ${config.seekSeconds} seconds`} onClick={() => seek(1)}><Icon name="rotate-right" /> {config.seekSeconds}</button>
          <button class="secondary" aria-pressed={subtitlesEnabled()} disabled={!hasSubtitles() || isChangingSubtitles()} style="position: absolute; right: 0;"
            onClick={() => void toggleSubtitles()}>
            <Icon name="closed-captioning" /> Subtitles: {subtitlesEnabled() ? 'On' : 'Off'}{!hasSubtitles() ? ' (unavailable)' : ''}
          </button>
          </div>
        </footer>
      </Show>
    </div>
  );
}
