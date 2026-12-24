import { createSignal } from 'solid-js';

export type Screen =
  | { name: 'library' }
  | { name: 'server' }
  | { name: 'details'; itemId: string }
  | { name: 'player'; id: string; title: string; resumeSeconds: number };

interface Entry { screen: Screen; focusKey?: string }

/** Keeps one browser history entry per screen, so the remote's Back button stays in the app. */
export function createNavigator() {
  const [entries, setEntries] = createSignal<Entry[]>([{ screen: { name: 'library' } }]);
  let libraryState = { isShowingShows: false, searchText: '' };
  history.replaceState({ depth: 0 }, '');

  window.addEventListener('popstate', (event) => {
    const depth: number = event.state?.depth ?? 0;
    setEntries((current) => current.slice(0, depth + 1));
  });
  // Packaged LG apps send a key instead of using browser history.
  window.addEventListener('keydown', (event) => {
    const isTyping = document.activeElement instanceof HTMLInputElement;
    if (event.keyCode === 461 || event.key === 'Escape' || (event.key === 'Backspace' && !isTyping)) {
      if (entries().length === 1) return;
      event.preventDefault();
      history.back();
    }
  });

  const top = () => entries()[entries().length - 1]!;

  return {
    current: () => top().screen,
    rememberedFocusKey: () => top().focusKey,
    libraryState,
    push(screen: Screen): void {
      const focusKey = (document.activeElement as HTMLElement | null)?.dataset.focusKey;
      const previous = entries().slice(0, -1).concat({ ...top(), focusKey });
      history.pushState({ depth: previous.length }, '');
      setEntries(previous.concat({ screen }));
    },
    back: () => history.back(),
    reset(): void {
      const depth = entries().length - 1;
      if (depth > 0) history.go(-depth);
      libraryState.isShowingShows = false;
      libraryState.searchText = '';
    },
  };
}
export type Navigator = ReturnType<typeof createNavigator>;
