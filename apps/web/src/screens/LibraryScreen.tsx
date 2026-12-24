import type { createJellyfinCore, Movie } from '@jellyfin-tv/core';
import { createResource, createSignal, For, Show } from 'solid-js';

export function LibraryScreen(props: {
  jellyfin: ReturnType<typeof createJellyfinCore>;
  onPlay(movie: Movie): void;
}) {
  const [searchText, setSearchText] = createSignal('');
  const [submittedSearch, setSubmittedSearch] = createSignal({ text: '' });
  const [movies] = createResource(submittedSearch, ({ text }) => props.jellyfin.library.listMovies(text));

  return (
    <section>
      <form onSubmit={(event) => { event.preventDefault(); setSubmittedSearch({ text: searchText() }); }}>
        <input aria-label="Search movies" placeholder="Search movies" value={searchText()}
          onInput={(event) => setSearchText(event.currentTarget.value)} />
      </form>
      <Show when={!movies.loading} fallback={<p>Loading movies…</p>}>
        <Show when={!movies.error} fallback={<p class="error">Could not load movies. Search to try again.</p>}>
          <For each={movies()} fallback={<p>No movies found.</p>}>
            {(movie) => (
              <button class="movie" onClick={() => props.onPlay(movie)}>
                {movie.title} {movie.year ? `(${movie.year})` : ''} {movie.resumeSeconds > 0 ? ', resume' : ''}
              </button>
            )}
          </For>
        </Show>
      </Show>
    </section>
  );
}
