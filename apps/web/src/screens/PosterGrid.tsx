import type { MediaItem } from '@jellyfin-tv/core';
import { For, Show } from 'solid-js';
import type { Navigator } from '../navigator';

/** Returns a ref that refocuses the control the viewer left from. */
export function restoreFocus(navigator: Navigator, focusKey: string) {
  return (element: HTMLElement) => {
    if (navigator.rememberedFocusKey() === focusKey) window.setTimeout(() => element.focus());
  };
}

export function PosterGrid(props: { items: MediaItem[] | undefined; navigator: Navigator }) {
  console.log('PosterGrid', props.items);
  return (
    <div class="grid">
      <For each={props.items} fallback={<p>Nothing found.</p>}>
        {(item) => (
          <button class="poster" data-focus-key={item.id} ref={restoreFocus(props.navigator, item.id)}
            onClick={() => props.navigator.push({ name: 'details', itemId: item.id })}>
            <span class="art">
              <Show when={item.posterUrl} fallback={item.title}>
                <img src={item.posterUrl} alt="" />
              </Show>
            </span>
            <span>{item.type === 'Episode' ? `${item.episodeNumber ?? ''}. ` : ''}{item.title}</span>
          </button>
        )}
      </For>
    </div>
  );
}
