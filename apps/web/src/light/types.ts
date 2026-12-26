export interface LightConfig {
  fpsCap: 0 | 15 | 24 | 30 | 45 | 60;
  renderScale: number;
  translucent: 'both' | 'tint' | 'dim-blur';
  softness: number;
  intensity: number;
  flare: boolean;
  motion: boolean;
  followFocus: boolean;
}

export interface LightEngine {
  init(options: { rayCanvas: HTMLCanvasElement; flareCanvas: HTMLCanvasElement; config: LightConfig; persist: boolean }): void;
  setPreset(name: 'home' | 'splash', options?: { restart?: boolean; snap?: boolean }): void;
  setSource(source: { x: number; y: number } | { el: Element; at: [number, number]; offset?: [number, number] }): void;
  pause(reason: string): void;
  resume(reason: string): void;
  isPaused(): boolean;
  setConfig(config: Partial<LightConfig>): void;
  getConfig(): LightConfig;
  stats(): { fps: number; occluders: number; receivers: number; paused: string[]; still: boolean; webgl: boolean; raySize: string };
  refresh(): void;
  destroy(): void;
}

declare global {
  interface Window { BBLight?: LightEngine }
}
