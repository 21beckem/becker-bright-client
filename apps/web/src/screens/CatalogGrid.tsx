import { Icon } from "../components/Icon";
import type { createJellyfinCore, LibrarySort, LibraryType } from '@jellyfin-tv/core';
import { createEffect, createResource, createSignal, For, Show } from 'solid-js';
import { Modal } from '../components/Modal';
import type { Navigator } from '../navigator';
import { PosterGrid } from './PosterGrid';
import { config } from '../config';

const sorts: { value: LibrarySort; label: string }[] = [
  { value: 'title', label: 'A–Z' }, { value: 'titleDescending', label: 'Z–A' },
  { value: 'releaseDate', label: 'Release date (newest)' }, { value: 'dateAdded', label: 'Date added (newest)' },
  { value: 'genre', label: 'Genre' },
];

export function CatalogGrid(props: { jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator; type: LibraryType; onSettled?(ready: boolean): void }) {
  const stateKey = props.type === 'all' ? 'home' : props.type;
  const [sort, setSort] = createSignal(props.navigator.libraryState.sorts[stateKey]);
  const [sortOpen, setSortOpen] = createSignal(false);
  const [resetFocus, setResetFocus] = createSignal(false);
  const [items, { refetch }] = createResource(sort, (value) => props.jellyfin.library.listCatalog({ type: props.type, sort: value, groupCollections: props.type === 'all' }));
  createEffect(() => props.onSettled?.(!items.loading));
  return <section aria-label="All titles">
    <header class="section-heading">
      <h2>All</h2>
      <button class="secondary" classList={{ 'bb-lit': config.light.enabled }} data-light="receives" data-focus-key="sort" aria-label={`Sort: ${sorts.find((option) => option.value === sort())?.label}`} onClick={() => setSortOpen(true)}>
        <Icon name="sort" /> {sorts.find((option) => option.value === sort())?.label}
      </button>
    </header>
    <Show when={!items.loading} fallback={<p role="status">Loading titles…</p>}>
      <Show when={!items.error} fallback={<><p class="error">Could not load titles.</p><button onClick={() => refetch()}>Try again</button></>}>
        <PosterGrid items={items()} navigator={props.navigator} focusPrefix="all-" resetFocus={resetFocus()} />
      </Show>
    </Show>
    <Show when={sortOpen()}>
      <Modal title="Sort titles" onCancel={() => setSortOpen(false)}>
        <div class="sort-options">
          <For each={sorts}>{(option) => <button class="secondary" aria-pressed={sort() === option.value} onClick={() => {
            props.navigator.libraryState.sorts[stateKey] = option.value;
            setResetFocus(true);
            setSortOpen(false);
            if (sort() === option.value) void refetch();
            else setSort(option.value);
          }}>{option.label}</button>}</For>
        </div>
        <button class="secondary" data-modal-cancel onClick={() => setSortOpen(false)}><Icon name="xmark" /> Cancel</button>
      </Modal>
    </Show>
  </section>;
}
