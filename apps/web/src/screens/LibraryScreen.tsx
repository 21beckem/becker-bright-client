import type { createJellyfinCore } from '@jellyfin-tv/core';
import { createResource, createSignal, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { PosterGrid } from './PosterGrid';

export function LibraryScreen(props: { jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator }) {
  const saved = props.navigator.libraryState;
  const [searchText, setSearchText] = createSignal(saved.searchText);
  const [request, setRequest] = createSignal({ ...saved });
  const [items] = createResource(request, ({ isShowingShows, searchText: text }) =>
    isShowingShows ? props.jellyfin.library.listShows(text) : props.jellyfin.library.listMovies(text));

  // Only entering the page moves focus. Switching tabs or searching leaves it alone.
  let isFirstLoad = true;

  function update(isShowingShows: boolean): void {
    isFirstLoad = false;
    saved.isShowingShows = isShowingShows;
    saved.searchText = searchText();
    setRequest({ ...saved });
  }

  return (
    <section>
      <button classList={{ secondary: request().isShowingShows }} onClick={() => update(false)}>Movies</button>
      <button classList={{ secondary: !request().isShowingShows }} onClick={() => update(true)}>Shows</button>
      <form onSubmit={(event) => { event.preventDefault(); update(request().isShowingShows); }}>
        <input aria-label="Search" placeholder="Search" value={searchText()}
          onInput={(event) => setSearchText(event.currentTarget.value)} />
      </form>
      <Show when={!items.loading} fallback={<p>Loading…</p>}>
        <Show when={!items.error} fallback={<p class="error">Could not load the library. Search to try again.</p>}>
          <PosterGrid items={items()} navigator={props.navigator} focusFirst={isFirstLoad} />
        </Show>
      </Show>
    </section>
  );
}
