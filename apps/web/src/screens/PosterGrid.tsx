import type { MediaItem } from '@jellyfin-tv/core';
import { For, Show } from 'solid-js';
import type { Navigator } from '../navigator';

/** Returns a ref that refocuses the control the viewer left from. */
export function restoreFocus(navigator: Navigator, focusKey: string, isDefault = false) {
  return (element: HTMLElement) => {
    const remembered = navigator.rememberedFocusKey();
    if (remembered ? remembered === focusKey : isDefault) window.setTimeout(() => element.focus());
  };
}

export function PosterGrid(props: { items: MediaItem[] | undefined; navigator: Navigator; focusFirst: boolean }) {
  return (
    <div class="grid">
      <For each={props.items} fallback={<p>Nothing found.</p>}>
        {(item, index) => (
          <button class="poster" data-focus-key={item.id} ref={restoreFocus(props.navigator, item.id, props.focusFirst && index() === 0)}
            onClick={() => props.navigator.push({ name: 'details', itemId: item.id })}>
            <span class="art">
              <Show when={item.imageUrl} fallback={item.title}>
                <img src={item.imageUrl} alt="" />
              </Show>
            </span>
            <span>{item.type === 'Episode' ? `${item.episodeNumber ?? ''}. ` : ''}{item.title}</span>
          </button>
        )}
      </For>
    </div>
  );
}
