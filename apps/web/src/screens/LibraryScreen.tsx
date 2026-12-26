import { Icon } from "../components/Icon";
import type { createJellyfinCore } from '@jellyfin-tv/core';
import { Match, Switch } from 'solid-js';
import type { Navigator, Section } from '../navigator';
import { CatalogGrid } from './CatalogGrid';
import { HomeScreen } from './HomeScreen';
import { SearchScreen } from './SearchScreen';

export function LibraryScreen(props: {
  jellyfin: ReturnType<typeof createJellyfinCore>; navigator: Navigator; section: Section;
  userName: string; serverName: string; onSignOut(): void;
  onHomeReady?(ready: boolean): void;
}) {
  return <section class="screen-content">
    <h1>{props.section === 'home' ? 'Home' : props.section === 'movies' ? 'Movies' : props.section === 'shows' ? 'Shows' : props.section === 'collections' ? 'Collections' : props.section === 'search' ? 'Search' : 'Settings'}</h1>
    <Switch>
      <Match when={props.section === 'home'}><HomeScreen jellyfin={props.jellyfin} navigator={props.navigator} onReady={props.onHomeReady} /></Match>
      <Match when={props.section === 'movies'}><CatalogGrid jellyfin={props.jellyfin} navigator={props.navigator} type="movies" /></Match>
      <Match when={props.section === 'shows'}><CatalogGrid jellyfin={props.jellyfin} navigator={props.navigator} type="shows" /></Match>
      <Match when={props.section === 'collections'}><CatalogGrid jellyfin={props.jellyfin} navigator={props.navigator} type="collections" /></Match>
      <Match when={props.section === 'search'}><SearchScreen jellyfin={props.jellyfin} navigator={props.navigator} /></Match>
      <Match when={props.section === 'settings'}>
        <h2>About Becker Bright TV</h2>
        <p>Version 0.1.0 · A TV client for your Bright library.</p>
        <p>Connected to {props.serverName} as {props.userName}.</p>
        <button class="secondary" data-focus-key="sign-out" onClick={props.onSignOut}><Icon name="right-from-bracket" /> Sign out</button>
      </Match>
    </Switch>
  </section>;
}
