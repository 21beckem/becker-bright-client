import type { PlaybackSession } from '@jellyfin-tv/core';
import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { config } from '../config';

type FrameProvider = NonNullable<Awaited<ReturnType<PlaybackSession['getPreviewFrames']>>>;
export function Scrubber(props: { position: number; duration: number; frames?: FrameProvider;
  onCommit(seconds: number): void; onActive(active: boolean): void }) {
  const [draft, setDraft] = createSignal<number>();
  const [hover, setHover] = createSignal<number>();
  const [imageFailed, setImageFailed] = createSignal(false);
  let holdTimer: number | undefined;
  let heldKey = '';
  let heldAt = 0;
  const previewTime = () => draft() ?? hover();
  const frame = () => props.frames?.(previewTime() ?? props.position);
  createEffect(() => props.onActive(draft() !== undefined));
  createEffect(() => { frame()?.url; setImageFailed(false); });
  const time = (seconds: number) => {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  };
  function stopHold() { window.clearInterval(holdTimer); heldKey = ''; }
  function commit() {
    stopHold();
    const target = draft();
    if (target !== undefined) props.onCommit(target);
    setDraft(undefined);
    setHover(undefined);
  }
  function cancel() { stopHold(); setDraft(undefined); setHover(undefined); }
  function step(direction: number, multiplier = 1) {
    setDraft((value) => Math.max(0, Math.min(props.duration, (value ?? props.position) + direction * config.scrubStepSeconds * multiplier)));
  }
  onMount(() => {
    const back = (event: Event) => { if (draft() !== undefined) { event.preventDefault(); cancel(); } };
    window.addEventListener('app-back', back);
    window.addEventListener('blur', stopHold);
    onCleanup(() => { stopHold(); window.removeEventListener('app-back', back); window.removeEventListener('blur', stopHold); });
  });
  return <div class="scrubber">
    <Show when={previewTime() !== undefined}>
      <div class="scrub-preview" role="status">
        <Show when={frame() && !imageFailed()} fallback={<p>Preview unavailable</p>}>
          <div class="preview-crop" style={{ width: `${frame()!.width}px`, height: `${frame()!.height}px` }}>
            <img alt="Seek preview" src={frame()!.url} onError={() => setImageFailed(true)}
              style={{ width: `${frame()!.sheetWidth}px`, height: `${frame()!.sheetHeight}px`, left: `${-frame()!.x}px`, top: `${-frame()!.y}px` }} />
          </div>
        </Show>
        <span>{time(previewTime()!)} / {time(props.duration)}</span>
      </div>
    </Show>
    <input type="range" aria-label="Playback position" aria-valuetext={time(draft() ?? props.position)}
      min="0" max={props.duration || 1} step="1" value={draft() ?? props.position} disabled={props.duration <= 0}
      onBlur={cancel}
      onInput={(event) => setDraft(Number(event.currentTarget.value))}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerUp={commit} onPointerCancel={cancel}
      onPointerMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        setHover(Math.max(0, Math.min(props.duration, (event.clientX - bounds.left) / bounds.width * props.duration)));
      }} onPointerLeave={() => setHover(undefined)}
      onKeyUp={(event) => { if (event.key === heldKey) stopHold(); }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault(); event.stopPropagation();
          if (heldKey === event.key) return;
          stopHold(); heldKey = event.key; heldAt = Date.now();
          const direction = event.key === 'ArrowRight' ? 1 : -1;
          step(direction);
          holdTimer = window.setInterval(() => step(direction,
            Math.min(config.scrubMaxMultiplier, 1 + Math.floor((Date.now() - heldAt) / Math.max(1, config.scrubAccelerationMilliseconds)))),
          Math.max(16, config.scrubRepeatMilliseconds));
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault(); event.stopPropagation(); commit();
        } else if ((event.key === 'Escape' || event.keyCode === 461 || event.key === 'Backspace') && draft() !== undefined) {
          event.preventDefault(); event.stopPropagation(); cancel();
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault(); event.stopPropagation(); setDraft(event.key === 'Home' ? 0 : props.duration);
        }
      }} />
    <Show when={draft() !== undefined}><small>Press Select to seek · Back to cancel</small></Show>
  </div>;
}
