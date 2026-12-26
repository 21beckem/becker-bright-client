import type { PlaybackSession } from '@jellyfin-tv/core';
import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { config } from '../config';

type FrameProvider = NonNullable<Awaited<ReturnType<PlaybackSession['getPreviewFrames']>>>;
export function Scrubber(props: { position: number; duration: number; frames?: FrameProvider;
  onCommit(seconds: number): void; onActive(active: boolean): void }) {
  const [draft, setDraft] = createSignal<number>();
  const [hover, setHover] = createSignal<number>();
  const [imageFailed, setImageFailed] = createSignal(false);
  let pointer: number | undefined;
  const value = () => Math.max(0, Math.min(props.duration, draft() ?? props.position));
  const percent = () => props.duration > 0 ? value() / props.duration * 100 : 0;
  function pointerTime(event: PointerEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(props.duration, (event.clientX - bounds.left) / Math.max(1, bounds.width) * props.duration)));
  }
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
  function cancel() { pointer = undefined; stopHold(); setDraft(undefined); setHover(undefined); }
  function step(direction: number, multiplier = 1) {
    setDraft((value) => Math.max(0, Math.min(props.duration, (value ?? props.position) + direction * config.scrubStepSeconds * multiplier)));
  }
  onMount(() => {
    const back = (event: Event) => { if (draft() !== undefined) { event.preventDefault(); cancel(); } };
    window.addEventListener('app-back', back);
    window.addEventListener('blur', cancel);
    onCleanup(() => { stopHold(); window.removeEventListener('app-back', back); window.removeEventListener('blur', cancel); });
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
    <div class="timeline" role="slider" aria-label="Playback position" aria-orientation="horizontal"
      aria-valuetext={`${time(value())} of ${time(props.duration)}`}
      aria-valuemin={0} aria-valuemax={props.duration || 0} aria-valuenow={value()}
      aria-disabled={props.duration <= 0} tabIndex={props.duration > 0 ? 0 : -1}
      style={{ '--position': `${percent()}%` }}
      onBlur={cancel}
      onPointerDown={(event) => {
        if (props.duration <= 0 || event.button !== 0 || pointer !== undefined) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        stopHold(); pointer = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDraft(pointerTime(event));
      }}
      onPointerUp={(event) => {
        if (pointer !== event.pointerId) return;
        setDraft(pointerTime(event)); pointer = undefined;
        event.currentTarget.releasePointerCapture(event.pointerId); commit();
      }}
      onPointerCancel={cancel} onLostPointerCapture={() => { if (pointer !== undefined) cancel(); }}
      onPointerMove={(event) => {
        if (props.duration <= 0) return;
        if (pointer === event.pointerId) setDraft(pointerTime(event));
        else if (pointer === undefined && event.pointerType !== 'touch') setHover(pointerTime(event));
      }} onPointerLeave={() => setHover(undefined)}
      onKeyUp={(event) => { if (event.key === heldKey) stopHold(); }}
      onKeyDown={(event) => {
        if (props.duration <= 0 || pointer !== undefined) return;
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
      }}>
      <div class="timeline-track"><div class="timeline-fill" /></div>
      <div class="timeline-thumb" />
    </div>
    <Show when={draft() !== undefined}><small>Press Select to seek · Back to cancel</small></Show>
  </div>;
}
