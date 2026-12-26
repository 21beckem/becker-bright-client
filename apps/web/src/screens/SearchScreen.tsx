import type { createJellyfinCore } from '@jellyfin-tv/core';
import { createEffect, createResource, createSignal, For, onCleanup, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { PosterGrid } from './PosterGrid';

export function SearchScreen(props: { jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator }) {
  const [text, setText] = createSignal(props.navigator.libraryState.searchText);
  const [query, setQuery] = createSignal(text().trim());
  const [results, { refetch }] = createResource(query, (searchText) => searchText
    ? props.jellyfin.library.listCatalog({ searchText }) : Promise.resolve([]));
  createEffect(() => {
    const value = text();
    props.navigator.libraryState.searchText = value;
    const timer = window.setTimeout(() => setQuery(value.trim()), 300);
    onCleanup(() => window.clearTimeout(timer));
  });
  return <div class="search-layout">
    <section class="search-keyboard" aria-label="Search keyboard">
      <label for="search">Search your library</label>
      <input id="search" value={text()} placeholder="Movies, shows, episodes…" onInput={(event) => setText(event.currentTarget.value)} />
      <div class="keyboard">
        <For each={'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')}>{(letter) =>
          <button class="secondary" onClick={() => setText((value) => value + letter)}>{letter}</button>
        }</For>
      </div>
      <div class="keyboard-actions">
        <button class="secondary" onClick={() => setText((value) => value + ' ')}>Space</button>
        <button class="secondary" aria-label="Delete last character" onClick={() => setText((value) => value.slice(0, -1))}>Delete</button>
        <button class="secondary" onClick={() => setText('')}>Clear</button>
      </div>
    </section>
    <section aria-label="Search results">
      <h2>Results</h2>
      <Show when={query()} fallback={<p>Choose letters to find something to watch.</p>}>
        <Show when={!results.loading && query() === text().trim()} fallback={<p role="status">Searching…</p>}>
          <Show when={!results.error} fallback={<><p class="error">Search failed.</p><button onClick={() => refetch()}>Try again</button></>}>
            <PosterGrid items={results()} navigator={props.navigator} focusPrefix="search-" />
          </Show>
        </Show>
      </Show>
    </section>
  </div>;
}
