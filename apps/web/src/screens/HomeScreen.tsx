import type { createJellyfinCore, MediaItem } from '@jellyfin-tv/core';
import { createResource, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { CatalogGrid } from './CatalogGrid';
import { PosterGrid } from './PosterGrid';

function HomeRow(props: { title: string; load(): Promise<MediaItem[]>; navigator: Navigator; prefix: string; resume?: boolean }) {
  const [items, { refetch }] = createResource(props.load);
  return <section aria-label={props.title}>
    <h2>{props.title}</h2>
    <Show when={!items.loading} fallback={<p role="status">Loading…</p>}>
      <Show when={!items.error} fallback={<><p class="error">Could not load {props.title.toLowerCase()}.</p><button onClick={() => refetch()}>Try again</button></>}>
        <Show when={items()?.length} fallback={<p>{props.resume ? 'Your in-progress titles will appear here.' : 'No suggestions available yet.'}</p>}>
          <PosterGrid items={items()} navigator={props.navigator} row focusPrefix={props.prefix}
            onSelect={props.resume ? (item) => props.navigator.push({ name: 'player', id: item.id, title: item.title, resumeSeconds: item.resumeSeconds }) : undefined} />
        </Show>
      </Show>
    </Show>
  </section>;
}

export function HomeScreen(props: { jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator }) {
  return <>
    <HomeRow title="Continue watching" load={props.jellyfin.library.listContinueWatching} navigator={props.navigator} prefix="resume-" resume />
    {/* <HomeRow title="Suggested" load={props.jellyfin.library.listSuggested} navigator={props.navigator} prefix="suggested-" /> */}
    <CatalogGrid {...props} type="all" />
  </>;
}
