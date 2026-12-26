import './light-engine.js';
import { config } from '../config';

/** Own the decorative layers without changing the app's focus or navigation. */
export function installLight() {
  const engine = window.BBLight!;
  const root = document.documentElement;
  const rayCanvas = document.getElementById('bb-rays') as HTMLCanvasElement;
  const flareCanvas = document.getElementById('bb-flare') as HTMLCanvasElement;
  let splash = false;
  let playback = false;
  let disposed = false;
  root.classList.add('bb-enabled');
  rayCanvas.hidden = flareCanvas.hidden = false;
  engine.init({ rayCanvas, flareCanvas, config: config.light, persist: false });

  function followFocus() {
    if (disposed || splash || playback) return;
    // Dialogs retain the source behind them; opening a dialog must not restart the light.
    if (document.activeElement?.closest('[role="dialog"]')) return;
    const target = document.activeElement?.closest('.poster, .sidebar button, [data-focus-light]');
    if (config.light.followFocus && target) {
      const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
      engine.setSource({ el: target, at: [0, 0], offset: [-0.55 * rem, -0.55 * rem] });
    } else engine.setSource({ x: 0.34, y: -0.08 });
  }
  const afterFocus = () => { void Promise.resolve().then(followFocus); };
  document.addEventListener('focusin', followFocus);
  document.addEventListener('focusout', afterFocus);
  // Font metrics change the logo's source position, including in still-frame mode.
  void document.fonts?.ready.then(() => { if (!disposed) engine.refresh(); });

  return {
    setScreen(next: 'home' | 'splash' | 'player') {
      playback = next === 'player';
      root.classList.toggle('bb-playing', playback);
      if (playback) { engine.pause('playback'); return; }
      const changed = splash !== (next === 'splash');
      splash = next === 'splash';
      if (changed) engine.setPreset(splash ? 'splash' : 'home', { restart: splash });
      if (splash) {
        const source = document.getElementById('splash-source');
        if (source) engine.setSource({ el: source, at: [0.5, 0.5] });
      } else followFocus();
      engine.resume('playback');
    },
    destroy() {
      disposed = true;
      document.removeEventListener('focusin', followFocus);
      document.removeEventListener('focusout', afterFocus);
      engine.destroy();
      rayCanvas.hidden = flareCanvas.hidden = true;
      root.classList.remove('bb-enabled', 'bb-playing');
    },
  };
}
