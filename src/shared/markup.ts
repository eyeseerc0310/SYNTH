// markup.ts (shared) — a place's page: its picture, the start card, the top
// bar, the controls panel and the edge tab. Put in place by each place's
// mount function, on its own page or inside the front page. (The ids are
// looked up inside the place's own host, so two places can sit side by side
// in the front page.)

export interface PlaceText {
  canvasLabel: string;   // what the picture is, for screen readers
  title: string;         // on the start card
  tagline: string;       // under it
  keys?: string;         // the keys hint (extra ones after Space, F and H)
}

export function placeHTML(t: PlaceText): string {
  return `
<canvas class="place-canvas" id="pic" role="img" aria-label="${t.canvasLabel}"></canvas>

<!-- first in the page, so it's the first thing Tab reaches -->
<div class="o-start" id="start-screen">
  <div class="o-card px-box">
    <h1>${t.title}</h1>
    <p>${t.tagline}</p>
    <button class="px-btn big" id="start" type="button">START</button>
    <p class="o-moods-label">or start in a mood</p>
    <div class="o-moods" id="moods"></div>
    <p class="o-hint">SPACE pause &nbsp;·&nbsp; F fullscreen &nbsp;·&nbsp; H hide${t.keys ? ` &nbsp;·&nbsp; ${t.keys}` : ''}</p>
  </div>
</div>

<header class="o-bar">
  <a class="px-btn" id="back" href="./" aria-label="Back to the start page"></a>
  <div class="o-right">
    <button class="px-btn icon" id="full" type="button" aria-label="Fullscreen (F)" title="Fullscreen (F)"></button>
  </div>
</header>

<!-- The controls. On a phone (or a tablet held upright) a sheet along the
     bottom: pull it up for more. Wider, a panel down the right side that
     can stay put or hide itself (a tab on the edge brings it back). Play,
     Intensity and Volume are always at its top. -->
<aside class="o-panel" id="panel" aria-label="Controls">
  <button class="o-grab" id="grab" type="button" aria-controls="panel-body" aria-expanded="false"><i></i></button>
  <div class="o-side-head">
    <span class="o-side-title">CONTROLS</span>
    <button class="px-btn icon" id="full-panel" type="button" aria-label="Fullscreen (F)" title="Fullscreen (F)"></button>
    <button class="px-btn icon" id="pin" type="button" aria-pressed="true" aria-label="Keep the panel open" title="Keep the panel open"></button>
    <button class="px-btn icon" id="hide" type="button" aria-label="Hide the panel" title="Hide the panel"></button>
  </div>
  <div class="o-mini-slot" id="mini-panel"></div>
  <div class="o-panel-body" id="panel-body"><div class="o-panel-inner" id="controls"></div></div>
</aside>

<button class="o-edge px-box" id="edge" type="button" aria-controls="panel" aria-label="Show the panel" title="Show the panel"><i></i></button>

<p class="o-sr" id="announce" aria-live="polite"></p>
`;
}
