import type { MediaItem } from '@jellyfin-tv/core';
import { For, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { focusAndScroll } from '../focusScroll';
import { config } from '../config';

/** Returns a ref that refocuses the control the viewer left from. */
export function restoreFocus(navigator: Navigator, focusKey: string, isDefault = false, resetFocus = false) {
  return (element: HTMLElement) => {
    const remembered = resetFocus ? undefined : navigator.rememberedFocusKey();
    if (remembered ? remembered === focusKey : isDefault) window.setTimeout(() => {
      if (element.isConnected && !document.querySelector('[role="dialog"]')) {
        focusAndScroll(element);
      }
    });
  };
}

export function PosterGrid(props: {
  items: MediaItem[] | undefined; navigator: Navigator; focusFirst?: boolean; row?: boolean; focusPrefix?: string;
  resetFocus?: boolean;
  onItemFocus?(item: MediaItem): void; onSelect?(item: MediaItem): void;
}) {
  return (
    <div classList={{ grid: !props.row, 'media-row': props.row }}>
      <For each={props.items} fallback={<p>Nothing found.</p>}>
        {(item, index) => (
          <button class="poster" classList={{ episode: item.type === 'Episode' }}
            aria-label={[item.seriesTitle, item.title].filter(Boolean).join(': ')}
            data-focus-key={`${props.focusPrefix ?? ''}${item.id}`}
            ref={restoreFocus(props.navigator, `${props.focusPrefix ?? ''}${item.id}`,
              !!(props.focusFirst || props.resetFocus) && index() === 0, props.resetFocus)}
            onFocus={() => props.onItemFocus?.(item)}
            onClick={() => props.onSelect ? props.onSelect(item) : props.navigator.push({ name: 'details', itemId: item.type === 'Episode' && item.seriesId ? item.seriesId : item.id })}>
            <span class="art">
              <Show when={item.imageUrl} fallback={config.hidePosterTitles ? undefined : item.title}>
                <img src={item.imageUrl} alt="" loading="lazy" />
              </Show>
            </span>
            <Show when={!config.hidePosterTitles}>
              <span>{item.type === 'Episode' ? `${item.episodeNumber ?? ''}. ` : ''}{item.title}</span>
              <Show when={item.seriesTitle}><small>{item.seriesTitle}</small></Show>
            </Show>
            <Show when={item.resumeSeconds > 0 && item.runtimeMinutes}>
              <progress aria-label="Watch progress" max={(item.runtimeMinutes ?? 1) * 60} value={item.resumeSeconds} />
            </Show>
          </button>
        )}
      </For>
    </div>
  );
}
