import type { createJellyfinCore, MediaItem } from '@jellyfin-tv/core';
import { createResource, createSignal, For, Show } from 'solid-js';
import type { Navigator } from '../navigator';
import { PosterGrid, restoreFocus } from './PosterGrid';
import { Icon } from '../components/Icon';
import { config } from '../config';

export function DetailsScreen(props: {
  jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator; itemId: string;
}) {
  const { library } = props.jellyfin;
  const [selectedEpisode, setSelectedEpisode] = createSignal<MediaItem>();
  const [details, { refetch }] = createResource(async () => {
    const requested = await library.getItemDetails(props.itemId);
    // Deep links to seasons or episodes still open the single show page.
    const item = (requested.type === 'Season' || requested.type === 'Episode') && requested.seriesId
      ? await library.getItemDetails(requested.seriesId) : requested;
    const seasons = item.type === 'Series' ? await library.listSeasons(item.id) : [];
    const members = item.type === 'BoxSet' ? await library.listCollectionItems(item.id) : [];
    return { item, seasons, members };
  });
  const isPlayable = (item: MediaItem) => ['Movie', 'Episode', 'MusicVideo', 'Video'].includes(item.type);
  const facts = (item: MediaItem) => [item.year, item.officialRating,
    item.runtimeMinutes && isPlayable(item) ? `${item.runtimeMinutes} min` : '', item.genres.join(', '),
  ].filter(Boolean).join(' · ');
  const play = (item: MediaItem, resumeSeconds = item.resumeSeconds) =>
    props.navigator.push({ name: 'player', id: item.id, title: item.seriesTitle ? `${item.seriesTitle}: ${item.title}` : item.title, resumeSeconds });

  function SeasonRow(rowProps: { season: MediaItem; seriesId: string; first: boolean }) {
    const [episodes, { refetch }] = createResource(() => library.listEpisodes(rowProps.seriesId, rowProps.season.id));
    return <section aria-label={rowProps.season.title}>
      <h2>{rowProps.season.title}</h2>
      <Show when={!episodes.loading} fallback={<p role="status">Loading episodes…</p>}>
        <Show when={!episodes.error} fallback={<><p class="error">Could not load episodes.</p><button onClick={() => refetch()}>Try again</button></>}>
          <PosterGrid items={episodes()} navigator={props.navigator} row focusFirst={rowProps.first}
            focusPrefix="episode-" onItemFocus={setSelectedEpisode} onSelect={(episode) => play(episode)} />
        </Show>
      </Show>
    </section>;
  }
  
  const art = (item: MediaItem) => {
    if (item.resumeSeconds > 0 && item.runtimeMinutes) {
      return { class: 'art progress', style: `--progress: ${(item.resumeSeconds / (item.runtimeMinutes * 60)) * 100}%` };
    }
    return { class: 'art' };
  };

  return <section class="title-page">
    <Show when={!details.error} fallback={<><p class="error">Could not load this title.</p><button onClick={() => refetch()}>Try again</button></>}>
      <Show when={details()} fallback={<p role="status">Loading…</p>}>{(loaded) =>
        <>
          <div class="title-summary">
            {/* <button class="secondary" data-focus-key="details-back" onClick={props.navigator.back}>Back</button> */}
            <div class="details">
              <Show when={loaded().item.imageUrl}>
                <div {...art(loaded().item)} data-light="opaque">
                  <img src={loaded().item.imageUrl} alt="" />
                  <span class="detail-light" classList={{ 'bb-lit': config.light.enabled }} data-light="receives" aria-hidden="true" />
                </div>
              </Show>
              <div>
                <h1>{loaded().item.title}</h1>
                <Show when={selectedEpisode()} fallback={
                  <>
                    <p>{facts(loaded().item)}</p>
                    <p class="overview">{loaded().item.overview}</p>
                  </>
                }>{(episode) =>
                  <>
                    <h2 class="episode-heading">S{episode().seasonNumber ?? 0} · E{episode().episodeNumber ?? 0}: {episode().title}</h2>
                    <p>{facts(episode())}</p>
                    <p class="overview">{episode().overview || loaded().item.overview}</p>
                  </>
                }</Show>
                <Show when={isPlayable(loaded().item)}>
                  <For each={loaded().item.resumeSeconds > 0 ? ['Resume', 'Start over'] : ['Play']}>{(label, index) =>
                    <button classList={{ 'bb-lit': config.light.enabled }} data-light="receives" data-focus-light
                      data-focus-key={`play-${label}`} ref={restoreFocus(props.navigator, `play-${label}`, index() === 0)}
                      onClick={() => play(loaded().item, label === 'Start over' ? 0 : loaded().item.resumeSeconds)} style="margin: 1em 1em 0 0;">
                        <Icon name="play" />
                        {label}
                      </button>
                  }</For>
                </Show>
              </div>
            </div>
          </div>
          <Show when={loaded().item.type === 'BoxSet'}>
            <div class="season-rows">
              <h2>In this collection</h2>
              <PosterGrid items={loaded().members} navigator={props.navigator} focusFirst focusPrefix="collection-" />
            </div>
          </Show>
          <Show when={loaded().item.type === 'Series'}>
            <div class="season-rows" aria-label="Seasons">
              <For each={loaded().seasons} fallback={<p>No seasons available.</p>}>{(season, index) =>
                <SeasonRow season={season} seriesId={loaded().item.id} first={index() === 0} />
              }</For>
            </div>
          </Show>
        </>
      }</Show>
    </Show>
  </section>;
}
