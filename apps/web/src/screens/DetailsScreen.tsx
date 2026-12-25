import type { createJellyfinCore, MediaItem } from '@jellyfin-tv/core';
import { createResource, For, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { PosterGrid, restoreFocus } from './PosterGrid';

export function DetailsScreen(props: {
  jellyfin: ReturnType<typeof createJellyfinCore>;
  navigator: Navigator;
  itemId: string;
}) {
  const { library } = props.jellyfin;
  const [details] = createResource(async () => {
    const item = await library.getItemDetails(props.itemId);
    const children = item.type === 'Series' ? await library.listSeasons(item.id)
      : item.type === 'Season' && item.seriesId ? await library.listEpisodes(item.seriesId, item.id)
      : [];
    return { item, children };
  });
  const isPlayable = (item: MediaItem) => item.type === 'Movie' || item.type === 'Episode';
  const facts = (item: MediaItem) => [
    item.year, item.officialRating, item.runtimeMinutes && isPlayable(item) ? `${item.runtimeMinutes} min` : '',
    item.genres.join(', '),
  ].filter(Boolean).join(' · ');

  const play = (item: MediaItem, resumeSeconds: number) =>
    props.navigator.push({ name: 'player', id: item.id, title: item.title, resumeSeconds });

  return (
    <section>
      <button class="secondary" onClick={props.navigator.back}>Back</button>
      <Show when={!details.error} fallback={<p class="error">Could not load this title.</p>}>
        <Show when={details()} fallback={<p>Loading…</p>}>
          {(loaded) => (
            <>
              <div class="details">
                <Show when={loaded().item.imageUrl}>
                  <img src={loaded().item.imageUrl} alt="" />
                </Show>
                <div>
                  <h1>{loaded().item.title}</h1>
                  <p>{facts(loaded().item)}</p>
                  <p>{loaded().item.overview}</p>
                  <Show when={isPlayable(loaded().item)}>
                    <For each={loaded().item.resumeSeconds > 0 ? ['Resume', 'Start over'] : ['Play']}>
                      {(label, index) => (
                        <button ref={(element) => window.setTimeout(() => { if (index() === 0) element.focus(); })}
                          onClick={() => play(loaded().item, label === 'Start over' ? 0 : loaded().item.resumeSeconds)}>
                          {label}
                        </button>
                      )}
                    </For>
                  </Show>
                </div>
              </div>
              <Show when={!isPlayable(loaded().item)}>
                <PosterGrid items={loaded().children} navigator={props.navigator} focusFirst />
              </Show>
            </>
          )}
        </Show>
      </Show>
    </section>
  );
}
