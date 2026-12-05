// markup.ts — SHALLOWS' page: the sea, the start card, the top bar, the
// controls panel and the floating bar. It's put in place by mountOcean
// (main.ts), on its own page (ocean.html) or inside the front page.

export const OCEAN_HTML = `
<canvas id="sea" role="img" aria-label="A shallow sea seen from above"></canvas>

<!-- first in the page, so it's the first thing Tab reaches -->
<div class="o-start" id="start-screen">
  <div class="o-card">
    <h1>SHALLOWS</h1>
    <p>a shallow sea that grows as you add to it</p>
    <button class="px-btn big" id="start" type="button">START</button>
    <p class="o-moods-label">or start in a mood</p>
    <div class="o-moods" id="moods"></div>
    <p class="o-hint">SPACE pause &nbsp;·&nbsp; F fullscreen &nbsp;·&nbsp; H hide</p>
  </div>
</div>

<header class="o-bar">
  <a class="px-btn" id="back" href="./" aria-label="Back to the start page"></a>
  <!-- what's on now: the scene you picked (* once you've changed it), the sleep countdown, paused -->
  <div class="o-status" id="status">
    <span class="o-name">SHALLOWS</span>
    <span class="o-chip o-scene" id="st-scene" title="The scene you picked (* changed since)" hidden></span>
    <span class="o-chip" id="st-sleep" title="Sleep timer" hidden></span>
    <span class="o-chip o-chip-paused" id="st-paused" hidden>PAUSED</span>
  </div>
  <div class="o-right">
    <button class="px-btn icon" id="full" type="button" aria-label="Fullscreen (F)" title="Fullscreen (F)"></button>
  </div>
</header>

<!-- The controls. On a phone (or a tablet held upright) a sheet along the
     bottom: pull it up for more. Wider, a panel down the right side that
     can stay put or hide itself. Play, Intensity and Volume are always at
     its top (and in the floating bar while the side panel is away). -->
<aside class="o-panel" id="panel" aria-label="Controls">
  <button class="o-grab" id="grab" type="button" aria-controls="panel-body" aria-expanded="false"><i></i></button>
  <div class="o-side-head">
    <span class="o-side-title">CONTROLS</span>
    <button class="px-btn icon" id="pin" type="button" aria-pressed="true" aria-label="Keep the panel open" title="Keep the panel open"></button>
    <button class="px-btn icon" id="hide" type="button" aria-label="Hide the panel" title="Hide the panel"></button>
  </div>
  <div class="o-mini-slot" id="mini-panel"></div>
  <div class="o-panel-body" id="panel-body"><div class="o-panel-inner" id="controls"></div></div>
</aside>

<div class="o-float" id="float">
  <div class="o-mini-slot" id="mini-float"></div>
  <button class="px-btn icon" id="open" type="button" aria-controls="panel" aria-label="Show the panel" title="Show the panel"></button>
</div>
<button class="o-edge" id="edge" type="button" aria-controls="panel" aria-label="Show the panel" title="Show the panel"><i></i></button>

<p class="o-sr" id="announce" aria-live="polite"></p>
`;
