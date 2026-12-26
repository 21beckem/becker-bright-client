import { createSignal, onCleanup } from 'solid-js';
import type { LibrarySort } from '@jellyfin-tv/core';

export type Section = 'search' | 'home' | 'movies' | 'shows' | 'collections' | 'settings';
export type Screen =
  | { name: 'library'; section: Section }
  | { name: 'server' }
  | { name: 'details'; itemId: string }
  | { name: 'player'; id: string; title: string; resumeSeconds: number };
interface Entry { screen: Screen; focusKey?: string }
const home = (): Entry => ({ screen: { name: 'library', section: 'home' } });
export const isBackKey = (event: KeyboardEvent) => event.keyCode === 461 || event.key === 'Escape'
  || (event.key === 'Backspace' && !(document.activeElement instanceof HTMLInputElement));

/** One history guard keeps browser Back and TV Back on the same confirmation path. */
export function createNavigator() {
  const [entries, setEntries] = createSignal<Entry[]>([home()]);
  const libraryState = { searchText: '', sorts: { home: 'title', movies: 'title', shows: 'title', collections: 'title' } as Record<string, LibrarySort> };
  let onExit = () => {};
  let isExiting = false;
  if (!history.state?.tvGuard) {
    history.replaceState({ tvBase: true }, '');
    history.pushState({ tvGuard: true }, '');
  }
  const top = () => entries()[entries().length - 1]!;
  const remember = () => ({ ...top(), focusKey: (document.activeElement as HTMLElement | null)?.dataset.focusKey });
  function back(): void {
    const modalBack = new Event('app-back', { cancelable: true });
    if (!window.dispatchEvent(modalBack)) return;
    if (entries().length > 1) setEntries((current) => current.slice(0, -1));
    else onExit();
  }
  function handlePop(): void {
    if (isExiting) return;
    history.pushState({ tvGuard: true }, '');
    back();
  }
  function handleKey(event: KeyboardEvent): void {
    if (!isBackKey(event) || document.querySelector('[role="dialog"]')) return;
    event.preventDefault();
    back();
  }
  window.addEventListener('popstate', handlePop);
  window.addEventListener('keydown', handleKey);
  onCleanup(() => {
    window.removeEventListener('popstate', handlePop);
    window.removeEventListener('keydown', handleKey);
  });
  return {
    current: () => top().screen,
    section: (): Section => {
      const entry = [...entries()].reverse().find((entry) => entry.screen.name === 'library');
      return entry?.screen.name === 'library' ? entry.screen.section : 'home';
    },
    rememberedFocusKey: () => top().focusKey,
    libraryState,
    setExitHandler: (handler: () => void) => { onExit = handler; },
    push(screen: Screen): void { setEntries((current) => [...current.slice(0, -1), remember(), { screen }]); },
    selectSection(section: Section): void {
      const root = entries().length === 1 ? remember() : entries()[0]!;
      setEntries(section === 'home' ? [{ ...root, focusKey: undefined }] : [root, { screen: { name: 'library', section } }]);
    },
    back,
    reset(): void {
      libraryState.searchText = '';
      libraryState.sorts = { home: 'title', movies: 'title', shows: 'title', collections: 'title' };
      setEntries([home()]);
    },
    exit(): void {
      isExiting = true;
      // Packaged TV apps close their window; browser tabs return to the previous site.
      window.close();
      history.go(-2);
      // If a normal browser refuses to close, keep Back interception active.
      window.setTimeout(() => { isExiting = false; }, 500);
    },
  };
}
export type Navigator = ReturnType<typeof createNavigator>;
