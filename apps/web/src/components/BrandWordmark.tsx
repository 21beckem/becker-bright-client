import { For } from 'solid-js';

/** Real text glyphs receive light; the play triangle anchors the single source. */
export function BrandWordmark() {
  return <div class="splash-brand">
    <div class="wordmark" role="img" aria-label="Becker Bright">
      <div class="becker" aria-hidden="true">
        <For each={'BECKER'.split('')}>{(letter) => <span class="bb-glow" data-light="receives">{letter}</span>}</For>
      </div>
      <div class="bright" aria-hidden="true">
        <span class="bb-glow" data-light="receives">B</span><span class="bb-glow" data-light="receives">R</span>
        <span class="bb-glow letter-i" data-light="receives"><span class="stem" /><span class="tri" id="splash-source" /></span>
        <For each={'GHT'.split('')}>{(letter) => <span class="bb-glow" data-light="receives">{letter}</span>}</For>
      </div>
    </div>
    <p class="tagline bb-glow" data-light="receives">WATCH TOGETHER</p>
  </div>;
}
