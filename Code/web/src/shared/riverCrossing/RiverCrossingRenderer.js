import { VISUAL_CONFIG as CONFIG, STATE } from './riverCrossingVisuals.js';
import { uiScale, font } from '../ui/canvasText.js';
import { drawSun, easeInOut } from './sun.js';

// ── RiverCrossingRenderer ────────────────────────────────────────────────────
// Bright pastel line-art rendering, sized for young kids: soft pink sky,
// cheerful blue water, pastel green banks. Pure drawing, given render data
// built by the game class. Static camera — the boat moves across a fixed
// river. Shared by every River Crossing variant (breath, tap, ...) — they
// all look identical, only the input mechanic driving the boat differs.

function lerp(a, b, t) { return a + (b - a) * t; }

const COLORS = {
  bg:       '#ffe4ef',
  skyTop:   '#bfe6fb',
  ink:      '#4a3350',
  inkSoft:  'rgba(74,51,80,0.55)',
  inkFaint: 'rgba(74,51,80,0.25)',
  river:    '#7fd8f7',
  bank:     '#c8f2c4',
};

const FISH_COLORS = ['#f48fb1', '#ce93d8', '#f06292', '#ba68c8'];

// ── Day cycle colors ─────────────────────────────────────────────────────────
// Keyed by the day value d: 0 = run start (morning), 0.5 = half time (noon),
// 1 = run end (sundown turning into early night), NIGHT_D = after the run
// (sun gone, night). Between keys everything is blended linearly.
//   top/horizon: sky gradient; tint: [r, g, b, alpha] — the light of the
//   time of day, laid over the landscape (river, banks, trees, sheep, boat),
//   the clouds and the sky colors, but not over the sun (it stays bright and
//   easy to follow as the breathing guide) or the HUD text; stars: opacity.
const NIGHT_D = 1.15;
const DAY_KEYS = [
  { d: 0.00, top: '#cfe0f5', horizon: '#ffd2ae', tint: [255, 186, 120, 0.12], stars: 0 },    // morning light
  { d: 0.15, top: '#b4def7', horizon: '#ffe8d8', tint: [255, 214, 170, 0.04], stars: 0 },
  { d: 0.50, top: '#92d0f5', horizon: '#ddf2fd', tint: [255, 255, 255, 0.00], stars: 0 },    // midday blue
  { d: 0.75, top: '#a4d0f1', horizon: '#ffe8c8', tint: [255, 214, 150, 0.06], stars: 0 },    // afternoon
  { d: 0.90, top: '#a79bd4', horizon: '#ffab86', tint: [255, 130, 80, 0.16], stars: 0 },     // sundown
  { d: 1.00, top: '#4a4a8e', horizon: '#e397a6', tint: [70, 50, 140, 0.22], stars: 0.35 },   // early night
  { d: NIGHT_D, top: '#1f2352', horizon: '#4d4b8a', tint: [20, 25, 80, 0.36], stars: 1 },     // night (after the run)
];

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
for (const k of DAY_KEYS) { k.topRgb = hexRgb(k.top); k.horizonRgb = hexRgb(k.horizon); }
const rgb = (c) => `rgb(${c.map(Math.round).join(',')})`;
const mixArr = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

/** Sky colors, tint and star opacity at day value d (see DAY_KEYS). */
function dayLook(d) {
  let i = 0;
  while (i < DAY_KEYS.length - 2 && d > DAY_KEYS[i + 1].d) i++;
  const a = DAY_KEYS[i], b = DAY_KEYS[i + 1];
  const t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)));
  const tint = mixArr(a.tint, b.tint, t);
  const tinted = (c) => c.map((v, j) => lerp(v, tint[j], tint[3]));
  const top = tinted(mixArr(a.topRgb, b.topRgb, t));
  return {
    top: rgb(top),
    horizon: rgb(tinted(mixArr(a.horizonRgb, b.horizonRgb, t))),
    cloud: rgb(tinted([255, 255, 255])),
    cloudShade: rgb(tinted([214, 222, 240])),
    tint: `rgba(${tint.slice(0, 3).map(Math.round).join(',')},${tint[3].toFixed(3)})`,
    stars: lerp(a.stars, b.stars, t),
    // perceived brightness of the sky behind the HUD text (top of the screen)
    skyLum: (0.299 * top[0] + 0.587 * top[1] + 0.114 * top[2]) / 255,
  };
}

/** The day cycle's setup, for the run data: the day runs linearly with the run time. */
export function dayCycleInfo() {
  return {
    enabled: CONFIG.DAY_CYCLE,
    mapping: 'd = t_ms / (GAME_DURATION_SECS * 1000): 0 = morning, 0.5 = noon (sun highest), 1 = sundown / early night',
    keys: DAY_KEYS.filter((k) => k.d <= 1).map((k) => ({ d: k.d, sky_top: k.top, sky_horizon: k.horizon })),
  };
}

// HUD/overlay text: dark ink on the bright sky, light once the sky is dark.
const TEXT_DAY   = { ink: '#4a3350', soft: 'rgba(74,51,80,0.55)', halo: 'rgba(255,255,255,0)' };
const TEXT_NIGHT = { ink: '#fff6e8', soft: 'rgba(255,246,232,0.75)', halo: 'rgba(20,20,60,0.5)' };

// Pastel wool color of sheep number k (every sheep on both banks has its own
// k). Hues step by the golden angle, so any run of consecutive sheep is
// spread around the color wheel; greens (hue 80–160) are skipped so no sheep
// blends into the meadow. The face is a slightly deeper shade of the wool.
function sheepColors(k) {
  const hue = (160 + ((k * 137.508) % 280)) % 360;
  const light = k % 2 ? 84 : 89;
  const hsl = (sat, l) => `hsl(${hue.toFixed(0)} ${sat}% ${Math.min(97, l)}%)`;
  return {
    wool: hsl(75, light), woolLight: hsl(80, light + 9), woolDark: hsl(55, light - 13),
    face: hsl(60, light - 9), faceLight: hsl(65, light - 1), faceDark: hsl(45, light - 21),
  };
}

// the original pale pink sheep (no colors given)
const PLAIN_SHEEP = {
  wool: '#ffe4ef', woolLight: '#ffffff', woolDark: '#efc3d5',
  face: '#ffe4ef', faceLight: '#ffffff', faceDark: '#efc3d5',
};

// Simple 3D look: light comes from the top left. Round things get a radial
// gradient (highlight top-left → base → shade bottom-right), flat things a
// vertical one, and things standing on the meadow a soft shadow.
const SHADOW = 'rgba(40, 70, 40, 0.16)';

/** hex color blended towards another hex color (t = 0..1), as rgb() */
function mixHex(hex, other, t) {
  const a = hexRgb(hex), b = hexRgb(other);
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
}

/**
 * Radial "ball" gradient for a round shape at (cx, cy) with radius r. lx: 1 =
 * highlight on the left, -1 = on the right (for shapes drawn mirrored, so the
 * light still comes from the screen's left).
 */
function ballGradient(ctx, cx, cy, r, light, base, dark, lx = 1) {
  const g = ctx.createRadialGradient(cx - r * 0.4 * lx, cy - r * 0.45, r * 0.08, cx, cy, r * 1.1);
  g.addColorStop(0, light);
  g.addColorStop(0.5, base);
  g.addColorStop(1, dark);
  return g;
}

export class RiverCrossingRenderer {
  #canvas;
  #ctx;

  // Stable per-sheep/per-tree scatter offsets (normalized [0,1] within their
  // plot), generated once so positions don't jitter between frames — only
  // mapped to actual screen coordinates at draw time, so they still adapt
  // to canvas resizes.
  #rightSheepScatter;
  #leftSheepScatter;
  #leftTrees;
  #rightTrees;
  #fish;

  #s = 1; // uiScale() of the current frame — shrinks HUD/overlay text on phones
  #text = TEXT_DAY; // HUD/overlay text colors of the current frame (light on the night sky)

  constructor(container) {
    container.innerHTML = '<canvas id="game-canvas"></canvas>';
    this.#canvas = container.querySelector('#game-canvas');
    this.#ctx = this.#canvas.getContext('2d');

    this.#rightSheepScatter = RiverCrossingRenderer.#makeScatter(CONFIG.SHEEP_COUNT_RIGHT, 0);
    this.#leftSheepScatter  = RiverCrossingRenderer.#makeScatter(CONFIG.SHEEP_MAX_SHOWN_LEFT, CONFIG.SHEEP_COUNT_RIGHT);
    this.#leftTrees  = RiverCrossingRenderer.#makeTrees(CONFIG.TREE_COUNT_PER_BANK);
    this.#rightTrees = RiverCrossingRenderer.#makeTrees(CONFIG.TREE_COUNT_PER_BANK);
    this.#fish = RiverCrossingRenderer.#makeFish(CONFIG.FISH_COUNT);
    this.#tufts = { left: RiverCrossingRenderer.#makeTufts(160), right: RiverCrossingRenderer.#makeTufts(160) };
    this.#glints = Array.from({ length: 14 }, () => ({
      x: Math.random(), y: Math.random() ** 1.5,   // within the water, more near the surface
      phase: Math.random(), len: 6 + Math.random() * 10,
    }));
    this.#stars = Array.from({ length: 45 }, () => ({
      x: Math.random(),
      y: Math.random() ** 1.4,           // fraction of the sky height, denser towards the top
      r: 0.7 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
    }));
  }

  #stars;
  #glints; // sparkles on the water
  #tufts;  // grass tufts per bank

  static #makeScatter(count, colorOffset) {
    const [pMin, pMax] = CONFIG.SHEEP_WANDER_PERIOD_S;
    const rate = () => (2 * Math.PI) / lerp(pMin, pMax, Math.random()); // rad/s
    // Each sheep gets its own horizontal band of the meadow (bands shuffled,
    // so sheep added later — delivered ones — don't fill top to bottom), with
    // a little jitter inside it. Unlike fully random heights, two sheep can't
    // land on the same spot, as long as the bands are taller than a sheep.
    const bands = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bands[i], bands[j]] = [bands[j], bands[i]];
    }
    return bands.map((band, i) => ({
      colors: sheepColors(colorOffset + i),
      tx: Math.random(),
      ty: (band + 0.5 + (Math.random() - 0.5) * 0.2) / count,
      // wander: two overlaid slow sines sideways (so the walk isn't a plain
      // back-and-forth), one for the small up/down sway
      w1: rate(), p1: Math.random() * Math.PI * 2,
      w2: rate() * 2.3, p2: Math.random() * Math.PI * 2,
      w3: rate() * 0.7, p3: Math.random() * Math.PI * 2,
      facing: Math.random() < 0.5 ? 1 : -1, // 1 = head left (as drawn), -1 = mirrored
    }));
  }

  /**
   * A sheep's wander at time t (s): sideways offset x and sway y in [-1, 1],
   * and its sideways speed relative to its own top speed (signed, ~[-1, 1]).
   */
  static #wander(s, t) {
    const a = s.w1 * t + s.p1;
    const b = s.w2 * t + s.p2;
    const x = 0.75 * Math.sin(a) + 0.25 * Math.sin(b);
    const vx = (0.75 * s.w1 * Math.cos(a) + 0.25 * s.w2 * Math.cos(b)) / (0.75 * s.w1 + 0.25 * s.w2);
    return { x, y: Math.sin(s.w3 * t + s.p3), vx };
  }

  static #makeTrees(count) {
    const [sMin, sMax] = CONFIG.TREE_SCALE;
    return Array.from({ length: count }, (_, i) => ({
      t: count === 1 ? 0.5 : i / (count - 1),
      jitter: (Math.random() - 0.5) * 0.7,     // x jitter, as a fraction of tree spacing
      scale: lerp(sMin, sMax, Math.random() ** 1.4), // skewed: more small trees than big ones
    }))
      // big trees first, so the small ones stand in front of them
      .sort((a, b) => b.scale - a.scale);
  }

  // Grass tufts: a row along each bank's top edge (spacing from the bank's
  // width at draw time) and a few scattered over the meadow.
  static #makeTufts(count) {
    return Array.from({ length: count }, () => ({
      jitter: (Math.random() - 0.5) * 0.8,
      tx: Math.random(), ty: Math.random(),
      h: 4 + Math.random() * 5,
      lean: (Math.random() - 0.5) * 0.8,
      phase: Math.random() * Math.PI * 2,
      dark: Math.random() < 0.5,
    }));
  }

  static #makeFish(count) {
    return Array.from({ length: count }, () => ({
      laneT:    Math.random(),                        // vertical position within the water
      startT:   Math.random(),                         // phase offset so fish don't move in sync
      speed:    0.012 + Math.random() * 0.01,           // fraction of water width per second
      bobPhase: Math.random() * Math.PI * 2,
      scale:    0.7 + Math.random() * 0.5,
      color:    FISH_COLORS[Math.floor(Math.random() * FISH_COLORS.length)],
    }));
  }

  get canvas() { return this.#canvas; }
  /** Scene size in CSS pixels — the unit all drawing (and the game's clouds) uses. */
  get width()  { return this.#canvas.clientWidth; }
  get height() { return this.#canvas.clientHeight; }

  #dpr = 1;

  /**
   * Matches the canvas's pixel buffer to its CSS size × device pixel ratio
   * (sharp on phones/tablets; capped at 2 to keep the fill cost down) and
   * sets the transform, so all drawing below is in CSS pixels.
   */
  #fitCanvas() {
    const w = this.#canvas.clientWidth;
    const h = this.#canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (this.#canvas.width !== pw || this.#canvas.height !== ph) {
      this.#canvas.width = pw;
      this.#canvas.height = ph;
    }
    this.#dpr = dpr;
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  /**
   * @param {object} d
   * @param {object} [d.breathGuide]  set when the sun shows the breathing
   *   rhythm: { exhaleS, inhaleS, t } — t = seconds since the guide started
   *   (null while not playing: the sun then rests at full size). Omitted:
   *   the plain small sun in the corner.
   * @param {number} [d.breathLevel]  0..1 live breath level, lengthens the
   *   guide sun's rays (breath game only)
   * @param {number} [d.dayProgress]  0..1 how far the run is (0 before it
   *   starts) — drives the day cycle (CONFIG.DAY_CYCLE). Omitted: fixed
   *   daylight, sun in the top-left corner.
   */
  draw({ state, countdownElapsed, score, timeLeftSecs, boatPos, hasSheep, sailAnim, clouds, now, hint,
         breathGuide = null, breathLevel = 0, dayProgress = null }) {
    const ctx = this.#ctx;
    const { w, h } = this.#fitCanvas();
    if (!w || !h) return;

    this.#s = uiScale(w, h); // text/HUD scale for this frame
    const layout = this.#layout(w, h, now);

    const day = CONFIG.DAY_CYCLE && dayProgress != null ? this.#advanceDay(state, dayProgress, now) : null;
    const look = dayLook(day ?? 0.5);
    this.#text = day == null || look.skyLum > 0.5 ? TEXT_DAY : TEXT_NIGHT;

    this.#drawBackground(ctx, w, h, layout.riverTop, day == null ? null : look);
    if (look.stars > 0.01) this.#drawStars(ctx, w, layout.riverTop, look.stars, now);
    const cloudColors = day == null ? ['#ffffff', '#d6def0'] : [look.cloud, look.cloudShade];
    if (breathGuide) {
      // the breathing-guide sun is drawn after the landscape, see below
      this.#drawClouds(ctx, clouds, cloudColors);
    } else {
      this.#drawSun(ctx, w, h, layout.riverTop, now, day);
      this.#drawClouds(ctx, clouds, cloudColors);
    }

    // The landscape — with the day cycle drawn on its own layer first, so the
    // time-of-day tint (morning gold, evening red, night blue) colors exactly
    // the landscape: trees and the mast still cover a low sun, but the sun
    // itself is never tinted.
    const land = day == null ? ctx : this.#landLayer();
    this.#drawRiver(land, layout, now);
    this.#drawFish(land, layout, now);
    this.#drawBank(land, layout, 'left');
    this.#drawBank(land, layout, 'right');
    this.#drawSheepFlock(land, layout, score, now);
    const cargo = this.#leftSheepScatter[score % CONFIG.SHEEP_MAX_SHOWN_LEFT].colors;
    this.#drawBoat(land, layout, { boatPos, hasSheep, sailAnim, now, cargo });
    if (land !== ctx) {
      land.save();
      land.globalCompositeOperation = 'source-atop'; // only where landscape was drawn
      land.fillStyle = look.tint;
      land.fillRect(0, 0, w, h);
      land.restore();
      ctx.drawImage(land.canvas, 0, 0, w, h);
    }

    // The breathing-guide sun goes in front of everything in the sky —
    // clouds, and the mast and sail of a boat passing under a low sun — so
    // nothing ever hides it. Clipped at the horizon, so it still sets behind
    // the river after the run.
    if (breathGuide) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, layout.riverTop + 2);
      ctx.clip();
      this.#drawGuideSun(ctx, w, h, layout.riverTop, now, day, breathGuide, breathLevel);
      ctx.restore();
    }

    // HUD and state texts — on the night sky light, with a soft dark halo
    ctx.save();
    if (this.#text === TEXT_NIGHT) {
      ctx.shadowColor = this.#text.halo;
      ctx.shadowBlur = 8 * this.#s;
    }
    this.#drawCounters(ctx, w, score, timeLeftSecs);

    // Per-game caption shown only while actually playing ("Puste in das
    // Segel!" / "Tippe so schnell du kannst!").
    if (state === STATE.PLAYING && hint) {
      this.#drawHint(ctx, w, h, hint);
    }

    switch (state) {
      case STATE.IDLE:      this.#drawIdle(ctx, w, h); break;
      case STATE.COUNTDOWN: this.#drawCountdown(ctx, w, h, countdownElapsed); break;
      case STATE.GAME_OVER: this.#drawGameOver(ctx, w, h, score); break;
    }
    ctx.restore();
  }

  #layout(w, h, now) {
    const riverTop    = h * CONFIG.RIVER_TOP_RATIO;
    const riverBottom = h * CONFIG.RIVER_BOTTOM_RATIO;
    const leftBankW   = w * CONFIG.RIVER_LEFT_BANK_RATIO;
    const rightBankW  = w * CONFIG.RIVER_RIGHT_BANK_RATIO;
    return {
      w, h,
      riverTop, riverBottom,
      riverY: (riverTop + riverBottom) / 2,
      riverLeftX:  leftBankW,
      riverRightX: w - rightBankW,
      groundBottom: h,
      now,
    };
  }

  // ── Background ──────────────────────────────────────────────────────────────

  #drawBackground(ctx, w, h, horizonY, look) {
    // without the day cycle (look = null): the original pastel sky, pink at the horizon
    const top = look?.top ?? COLORS.skyTop;
    const horizon = look?.horizon ?? COLORS.bg;
    const g = ctx.createLinearGradient(0, 0, 0, horizonY);
    g.addColorStop(0,    top);
    g.addColorStop(0.65, top);
    g.addColorStop(1,    horizon);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  #drawStars(ctx, w, horizonY, opacity, now) {
    const t = now / 1000;
    ctx.save();
    ctx.fillStyle = '#fffbe8';
    for (const s of this.#stars) {
      ctx.globalAlpha = opacity * (0.65 + 0.35 * Math.sin(t * 1.3 + s.phase));
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * horizonY * 0.85, s.r * Math.max(1, this.#s * 1.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ── Day cycle ───────────────────────────────────────────────────────────────

  #land = null; // offscreen layer for the landscape (day cycle only)

  /** The cleared landscape layer, sized like the main canvas, drawing in CSS pixels. */
  #landLayer() {
    if (!this.#land) this.#land = document.createElement('canvas').getContext('2d');
    const c = this.#land.canvas;
    const main = this.#canvas;
    if (c.width !== main.width || c.height !== main.height) { c.width = main.width; c.height = main.height; }
    else { this.#land.setTransform(1, 0, 0, 1, 0, 0); this.#land.clearRect(0, 0, c.width, c.height); }
    this.#land.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    return this.#land;
  }

  #dayValue = null;  // shown day value d (see DAY_KEYS), null = no day cycle yet
  #dayLastNow = null;

  /**
   * Advances the shown day value towards where the game is: exactly the run
   * progress while playing; after the run it moves on into the night over
   * DAY_SET_S; when a new run is started from there, it winds quickly back
   * to morning (during the countdown).
   */
  #advanceDay(state, progress, now) {
    const target = state === STATE.GAME_OVER ? NIGHT_D : Math.max(0, Math.min(1, progress));
    const dt = this.#dayLastNow == null ? 0 : Math.max(0, Math.min(0.1, (now - this.#dayLastNow) / 1000));
    this.#dayLastNow = now;
    let d = this.#dayValue;
    if (d == null || state === STATE.PLAYING) d = target;
    else if (target > d) d = Math.min(target, d + dt * (NIGHT_D - 1) / CONFIG.DAY_SET_S);
    else d = target + (d - target) * Math.exp(-dt / 0.35);
    if (Math.abs(d - target) < 1e-3) d = target;
    this.#dayValue = d;
    return d;
  }

  /**
   * Where the sun is at day value d: on an elliptical arc from low left
   * (d = 0) over the top (d = 0.5, `grow` > 1) to low right (d = 1), then
   * sinking behind the river. `baseR` = the sun's largest radius at grow 1;
   * it decides how far above the horizon the arc's ends are (face just
   * clear of the water) and how low noon must be for the rays to fit.
   */
  #sunPlacement(w, h, horizonY, baseR, d) {
    const [xStart, xEnd] = CONFIG.DAY_SUN_X;
    const g = CONFIG.DAY_SUN_NOON_GROWTH;
    const yLow = horizonY - baseR * 1.15;
    const yNoon = Math.min(yLow, Math.max(h * CONFIG.DAY_SUN_NOON_Y, baseR * (1 + g) * 2));
    if (d <= 1) {
      const a = Math.PI * Math.max(0, d);
      return {
        cx: w * lerp(xStart, xEnd, (1 - Math.cos(a)) / 2),
        cy: yLow - (yLow - yNoon) * Math.sin(a),
        grow: 1 + g * Math.sin(a),
      };
    }
    // after the run: sinks until even the rays are below the horizon
    const s = easeInOut(Math.min(1, (d - 1) / (NIGHT_D - 1)));
    return { cx: w * (xEnd + 0.02 * s), cy: lerp(yLow, horizonY + baseR * 2, s), grow: 1 };
  }

  // A simple smiling sun, bouncing very softly in place. With the day cycle
  // it travels the day arc; without, it sits in the top-left corner (clear
  // of the time/score counters, which live top-right).
  #drawSun(ctx, w, h, horizonY, now, day) {
    const t = now / 1000;
    const base = Math.min(w, h) * 0.055;
    const p = day == null ? { cx: w * 0.10, cy: h * 0.12, grow: 1 } : this.#sunPlacement(w, h, horizonY, base, day);
    const r = base * p.grow;
    const cx = p.cx + Math.sin(t * 0.35) * r * 0.12;
    const cy = p.cy + Math.sin(t * 0.5 + 1.3) * r * 0.18;

    drawSun(ctx, cx, cy, r, { ink: COLORS.ink });
  }

  // The sun as breathing guide — same animation as in the calibration: it
  // shrinks with an "o" mouth while breathing out and grows smiling while
  // breathing in. It shows the game's current prompt (guide.out): every
  // prompt change starts a new shrink/grow from wherever the sun is, eased
  // over one half breath, then it holds (e.g. stays small with the "o"
  // mouth while a paused crossing keeps the exhale prompt). Not playing: it
  // rests at full size. Bigger range than the plain sun.
  #sunFrac = null;        // current size: 0 = fully breathed out (rMin) … 1 = in (rMax)
  #sunPhase = null;       // prompt being shown: true = out, false = in, null = resting
  #sunPhaseStart = 0;
  #sunPhaseFrom = 1;      // size when the current phase started
  #sunLastNow = null;

  #drawGuideSun(ctx, w, h, horizonY, now, day, guide, level) {
    const m = Math.min(w, h);
    // with the day cycle: on the day arc, the whole breathing range a bit bigger around noon
    const place = day == null ? null : this.#sunPlacement(w, h, horizonY, m * CONFIG.GUIDE_SUN_MAX_R, day);
    const grow = place?.grow ?? 1;
    const rMin = m * CONFIG.GUIDE_SUN_MIN_R * grow;
    const rMax = m * CONFIG.GUIDE_SUN_MAX_R * grow;

    const dt = this.#sunLastNow == null ? 0 : Math.min(0.1, (now - this.#sunLastNow) / 1000);
    this.#sunLastNow = now;
    let frac;
    let mouth = 'smile';
    if (guide.active) {
      if (guide.out !== this.#sunPhase) {          // prompt changed: new phase from here
        this.#sunPhase = guide.out;
        this.#sunPhaseStart = now;
        this.#sunPhaseFrom = this.#sunFrac ?? 1;
      }
      const dur = (guide.out ? guide.exhaleS : guide.inhaleS) * 1000;
      const p = Math.min(1, (now - this.#sunPhaseStart) / dur);
      frac = lerp(this.#sunPhaseFrom, guide.out ? 0 : 1, easeInOut(p));
      if (guide.out) mouth = 'blow';
    } else {
      // resting: back to full size (eased), gentle pulse
      this.#sunPhase = null;
      const f = this.#sunFrac ?? 1;
      frac = f + (1 - f) * (1 - Math.exp(-dt / 0.15));
    }
    this.#sunFrac = frac;
    const pulse = guide.active ? 1 : 1 + 0.03 * Math.sin(now / 400);
    const r = lerp(rMin, rMax, frac) * pulse;

    // Without the day cycle: in the corner, with room for the longest rays
    // (≈1.95 r at full breath level) at full size.
    const reach = rMax * 2;
    const t = now / 1000;
    const cx = (place?.cx ?? Math.max(w * 0.10, reach)) + Math.sin(t * 0.35) * r * 0.06;
    const cy = (place?.cy ?? Math.max(h * 0.12, reach)) + Math.sin(t * 0.5 + 1.3) * r * 0.08;
    drawSun(ctx, cx, cy, r, {
      ink: COLORS.ink,
      lineScale: Math.max(1, r / 40),
      mouth,
      rayBoost: Math.max(0, Math.min(1, level)),
    });
  }

  // Clouds: lit from above — full color on top, a soft blue-grey underside.
  #drawClouds(ctx, clouds, [fill, shade]) {
    if (!clouds) return;
    ctx.strokeStyle = COLORS.inkFaint;
    ctx.lineWidth = 2;
    for (const c of clouds) {
      const g = ctx.createLinearGradient(0, c.y - c.size * 0.5, 0, c.y + c.size * 0.5);
      g.addColorStop(0, fill);
      g.addColorStop(0.45, fill);
      g.addColorStop(1, shade);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.size, c.size * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(c.x + c.size * 0.6, c.y + c.size * 0.1, c.size * 0.6, c.size * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // ── River ───────────────────────────────────────────────────────────────────

  /** y of the wavy water surface at x (the river's top edge). */
  #surfaceY(x, riverTop, t) {
    return riverTop + 3 + 2.4 * Math.sin(x * 0.045 - t * CONFIG.WAVE_SPEED * 0.8)
                        + 0.8 * Math.sin(x * 0.11 + t * 1.3);
  }

  #drawRiver(ctx, layout, now) {
    const { riverTop, riverLeftX, riverRightX, groundBottom } = layout;
    const t = now / 1000;
    const width = riverRightX - riverLeftX;

    // The water fills all the way to the bottom of the screen, with a gently
    // moving wavy surface on top (the sky shows through the troughs).
    const surface = () => {
      for (let x = riverLeftX; x <= riverRightX + 4; x += 4) {
        const xx = Math.min(x, riverRightX);
        ctx.lineTo(xx, this.#surfaceY(xx, riverTop, t));
      }
    };
    const water = ctx.createLinearGradient(0, riverTop, 0, groundBottom);
    water.addColorStop(0, '#9fe6fc');   // light near the far bank
    water.addColorStop(0.35, '#7fd6f5');
    water.addColorStop(1, '#4fb5e0');   // deeper in front
    ctx.fillStyle = water;
    ctx.beginPath();
    ctx.moveTo(riverLeftX, groundBottom);
    ctx.lineTo(riverLeftX, this.#surfaceY(riverLeftX, riverTop, t));
    surface();
    ctx.lineTo(riverRightX, groundBottom);
    ctx.closePath();
    ctx.fill();

    // bright rim along the surface, then its outline
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(riverLeftX, this.#surfaceY(riverLeftX, riverTop, t) + 2);
    for (let x = riverLeftX; x <= riverRightX; x += 4) ctx.lineTo(x, this.#surfaceY(x, riverTop, t) + 2);
    ctx.stroke();
    ctx.strokeStyle = COLORS.inkSoft;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(riverLeftX, this.#surfaceY(riverLeftX, riverTop, t));
    surface();
    ctx.stroke();

    // Waves travel left → right with the current. Each one is a dark line
    // with a light crest just above it, so they read as little ridges.
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const y = lerp(riverTop + 16, groundBottom - 10, (r + 0.5) / rows);
      const amp = 2.5 + r * 0.25; // a bit bigger in front
      const path = (dy) => {
        ctx.beginPath();
        for (let x = riverLeftX; x <= riverRightX; x += 5) {
          const py = y + dy + Math.sin(x * 0.05 - t * CONFIG.WAVE_SPEED + r * 1.7) * amp;
          if (x === riverLeftX) ctx.moveTo(x, py); else ctx.lineTo(x, py);
        }
      };
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      path(-2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(46,90,130,0.45)';
      ctx.lineWidth = 1.5;
      path(0);
      ctx.stroke();
    }

    // sparkles drifting with the current, fading in and out
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (const g of this.#glints) {
      const life = (g.phase + t * 0.25) % 1;           // 4 s per sparkle
      const a = Math.sin(life * Math.PI);
      const gx = riverLeftX + ((g.x + t * 0.02) % 1) * width;
      const gy = lerp(riverTop + 12, groundBottom - 12, g.y);
      ctx.globalAlpha = 0.7 * a * a;
      ctx.beginPath();
      ctx.moveTo(gx - g.len / 2, gy);
      ctx.lineTo(gx + g.len / 2, gy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';

    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(riverLeftX, riverTop);  ctx.lineTo(riverLeftX, groundBottom);
    ctx.moveTo(riverRightX, riverTop); ctx.lineTo(riverRightX, groundBottom);
    ctx.stroke();
  }

  // Small pink/purple fish, swimming back and forth across the water
  // (turning around at each edge) at their own randomized depth/speed.
  #drawFish(ctx, layout, now) {
    const { riverLeftX, riverRightX, riverTop, groundBottom } = layout;
    const margin = 24;
    const yTop = riverTop + 20;
    const yBottom = groundBottom - 16;
    const t = now / 1000;

    for (const f of this.#fish) {
      const cycle = ((f.startT + t * f.speed) % 1 + 1) % 1;
      const goingRight = cycle < 0.5;
      const pos = goingRight ? cycle * 2 : 2 - cycle * 2; // 0 -> 1 -> 0

      const fx = lerp(riverLeftX + margin, riverRightX - margin, pos);
      const fy = lerp(yTop, yBottom, f.laneT) + Math.sin(t * 0.9 + f.bobPhase) * 4;

      this.#drawOneFish(ctx, fx, fy, f.scale, goingRight, f.color, t + f.bobPhase, f.laneT);
    }
  }

  // Pseudo-3D fish: round shaded body with a light belly, back fin, a
  // swishing tail, and a big eye. Deeper fish are a little fainter.
  #drawOneFish(ctx, x, y, scale, facingRight, color, tailPhase, depth = 0) {
    const light = mixHex(color, '#ffffff', 0.55);
    const dark = mixHex(color, '#3a2050', 0.35);
    ctx.save();
    ctx.globalAlpha = 1 - depth * 0.35;
    ctx.translate(x, y);
    ctx.scale(facingRight ? scale : -scale, scale);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = COLORS.ink;
    const lx = facingRight ? 1 : -1; // light from the screen's top left

    // tail
    const wag = Math.sin(tailPhase * 4.5) * 4;
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.quadraticCurveTo(-13, -2 + wag * 0.5, -16, -6 + wag);
    ctx.quadraticCurveTo(-14, wag * 0.6, -16, 6 + wag);
    ctx.quadraticCurveTo(-13, 2 + wag * 0.5, -8, 0);
    ctx.fill();
    ctx.stroke();

    // back fin
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-4, -4);
    ctx.quadraticCurveTo(0, -9, 4, -4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // body
    ctx.fillStyle = ballGradient(ctx, 0, 0, 9, light, color, dark, lx);
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // light belly
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(0.5, 2.6, 6, 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // eye: white with a pupil and a tiny glint
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(4.2, -1.2, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.arc(4.7, -1.1, 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(4.4, -1.6, 0.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ── Banks ───────────────────────────────────────────────────────────────────

  #drawBank(ctx, layout, side) {
    const { w, riverTop, riverRightX, riverLeftX, groundBottom } = layout;
    const x0 = side === 'left' ? 0 : riverRightX;
    const x1 = side === 'left' ? riverLeftX : w;

    const grass = ctx.createLinearGradient(0, riverTop, 0, groundBottom);
    grass.addColorStop(0, '#d6f7d1');
    grass.addColorStop(1, '#b3e8ae');
    ctx.fillStyle = grass;
    ctx.fillRect(x0, riverTop, x1 - x0, groundBottom - riverTop);

    const plotW = x1 - x0;
    const tufts = this.#tufts[side];
    const t = layout.now / 1000;

    // a few tufts scattered over the meadow (the first dozen of the list)
    for (const g of tufts.slice(0, 12)) {
      this.#drawTuft(ctx, x0 + 10 + g.tx * (plotW - 20), lerp(riverTop + 30, groundBottom - 10, g.ty), g.h * 0.8, g, t);
    }

    const trees = side === 'left' ? this.#leftTrees : this.#rightTrees;
    const step = plotW / trees.length;
    for (const tree of trees) {
      const tx = x0 + plotW * 0.08 + tree.t * plotW * 0.84 + tree.jitter * step;
      this.#drawTree(ctx, tx, riverTop - 2, tree.scale);
    }

    // grass along the top edge, in front of the tree trunks
    const n = Math.min(tufts.length, Math.max(4, Math.round(plotW / 9)));
    for (let i = 0; i < n; i++) {
      const g = tufts[i];
      this.#drawTuft(ctx, x0 + ((i + 0.5 + g.jitter) / n) * plotW, riverTop + 2, g.h, g, t);
    }
  }

  // A small tuft of three grass blades, swaying slightly.
  #drawTuft(ctx, x, y, h, g, t) {
    const sway = Math.sin(t * 1.6 + g.phase) * 0.8;
    ctx.strokeStyle = g.dark ? '#5fae52' : '#7fcb6f';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [dx, k] of [[-1.8, 0.75], [0, 1], [1.8, 0.8]]) {
      const tipX = x + dx * 1.6 + (g.lean * h + sway) * k;
      ctx.moveTo(x + dx * 0.5, y);
      ctx.quadraticCurveTo(x + dx, y - h * k * 0.6, tipX, y - h * k);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Brown trunk, green canopy — a deliberate spot of color against the
  // otherwise monochrome-ink line art. Shaded: lit from the top left.
  #drawTree(ctx, x, groundY, scale = 1) {
    const trunkH  = 24 * scale;
    const canopyR = 15 * scale;
    const trunkW  = Math.max(1.5, 3 * scale);

    // soft shadow at the foot, falling to the right
    ctx.fillStyle = SHADOW;
    ctx.beginPath();
    ctx.ellipse(x + canopyR * 0.35, groundY + 4, canopyR * 0.75, canopyR * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    const bark = ctx.createLinearGradient(x - trunkW / 2, 0, x + trunkW / 2, 0);
    bark.addColorStop(0, '#9a6d47');
    bark.addColorStop(1, '#5e3e25');
    ctx.strokeStyle = bark;
    ctx.lineWidth = trunkW;
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(x, groundY - trunkH);
    ctx.stroke();

    const cy = groundY - trunkH - canopyR * 0.55;
    ctx.fillStyle = ballGradient(ctx, x, cy, canopyR, '#b4eca1', '#7fcf6e', '#4f9c45');
    ctx.strokeStyle = '#4a9a46';
    ctx.lineWidth = Math.max(1.2, 2 * scale);
    ctx.beginPath();
    ctx.arc(x, cy, canopyR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ── Sheep ───────────────────────────────────────────────────────────────────

  #drawSheepFlock(ctx, layout, score, now) {
    const { riverRightX, riverLeftX, w, riverTop, groundBottom } = layout;

    const scale  = CONFIG.SHEEP_SCALE;
    const marginX  = 30 * scale;
    const yTop     = riverTop + 36;          // stay clear of the treeline
    const yBottom  = groundBottom - 26 * scale;

    const t = now / 1000;

    // right bank — a small flock always available, doesn't deplete,
    // scattered across the whole plot rather than gridded by the river edge
    const right = this.#rightSheepScatter.slice(0, CONFIG.SHEEP_COUNT_RIGHT)
      .map((s) => this.#placeSheep(s, t, scale, riverRightX + marginX, w - marginX, yTop, yBottom));

    // left bank — grows with delivered score, scattered the same way
    const left = this.#leftSheepScatter.slice(0, Math.min(score, CONFIG.SHEEP_MAX_SHOWN_LEFT))
      .map((s) => this.#placeSheep(s, t, scale, marginX, riverLeftX - marginX, yTop, yBottom));

    // Back to front: a sheep lower on the meadow is nearer, so it's drawn
    // later and covers the ones behind it. Sorted every frame, since the
    // sheep sway up and down while they wander.
    for (const p of [...right, ...left].sort((a, b) => a.y - b.y)) {
      this.#drawSheep(ctx, p.x, p.y, scale, p.pose);
    }
  }

  // A bank sheep's current position and pose within the meadow [x0, x1] ×
  // [y0, y1]. The sideways range is shrunk to fit narrow meadows, and the
  // home position is placed so the whole range stays inside — no clamping,
  // so a sheep never "walks" in place against an edge.
  #placeSheep(s, t, scale, x0, x1, y0, y1) {
    const { x, y, vx } = RiverCrossingRenderer.#wander(s, t);
    const amp = Math.max(0, Math.min(CONFIG.SHEEP_WANDER_X_PX * scale, (x1 - x0) / 2));

    // Face the walking direction; ignore near-standstill to avoid flipping
    // back and forth at the turning points.
    if (vx > 0.15) s.facing = -1;       // walking right → mirror (drawn facing left)
    else if (vx < -0.15) s.facing = 1;

    const speed = Math.min(1, Math.abs(vx));
    return {
      x: lerp(x0 + amp, x1 - amp, s.tx) + x * amp,
      y: lerp(y0, y1, s.ty) + y * CONFIG.SHEEP_WANDER_Y_PX * scale,
      pose: { facing: s.facing, step: Math.sin(t * 9 + s.p1) * speed, colors: s.colors },
    };
  }

  /**
   * @param {object} [pose]
   * @param {number} [pose.facing=1]  1 = head on the left (as drawn), -1 = mirrored
   * @param {number} [pose.step=0]    -1..1 leg swing (0 = standing)
   * @param {{wool: string, face: string}} [pose.colors]  default: the original pale pink
   */
  #drawSheep(ctx, x, y, scale = 1, { facing = 1, step = 0, colors = null, shadow = true } = {}) {
    const c = colors ?? PLAIN_SHEEP;
    // soft shadow on the meadow, under the feet (doesn't bob)
    if (shadow) {
      ctx.fillStyle = SHADOW;
      ctx.beginPath();
      ctx.ellipse(x + 2 * scale, y + 13 * scale, 13 * scale, 2.8 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(x, y - Math.abs(step) * 0.8 * scale); // slight bob while walking
    ctx.scale(scale * facing, scale);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.6;
    // light from the top left of the screen, also for mirrored sheep
    ctx.fillStyle = ballGradient(ctx, 0, 0, 12, c.woolLight, c.wool, c.woolDark, facing);
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ballGradient(ctx, -13, -2, 5, c.faceLight, c.face, c.faceDark, facing);
    ctx.beginPath();
    ctx.arc(-13, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // legs: front and back pair swing in opposite directions while walking
    const swing = step * 2.5;
    ctx.beginPath();
    ctx.moveTo(-6, 7); ctx.lineTo(-6 + swing, 13);
    ctx.moveTo(6, 7);  ctx.lineTo(6 - swing, 13);
    ctx.stroke();

    ctx.restore();
  }

  // ── Boat ────────────────────────────────────────────────────────────────────

  #drawBoat(ctx, layout, { boatPos, hasSheep, sailAnim, now, cargo }) {
    const { riverLeftX, riverRightX, riverY } = layout;
    const S = CONFIG.BOAT_SCALE;
    const margin = 26 * S;
    const x = lerp(riverRightX - margin, riverLeftX + margin, boatPos);
    const bob = Math.sin(now / 500);
    const y = riverY + bob * 2;
    const t = now / 1000;

    // soft shadow in the water under the hull
    ctx.fillStyle = 'rgba(20, 70, 110, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, riverY + 12 * S, 27 * S, 3.2 * S, 0, 0, Math.PI * 2);
    ctx.fill();

    // wake behind the stern while the sail is full
    if (sailAnim > 0.05) {
      ctx.strokeStyle = `rgba(255,255,255,${0.75 * sailAnim})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const k = (t * 1.4 + i / 3) % 1;              // ripples moving away from the stern
        const wx = x + (24 + k * 30) * S * 0.5;
        const wy = riverY + 8 * S + i * 3;
        ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + 6 * S * 0.5, wy - 3, wx + 12 * S * 0.5, wy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = 'butt';
    }

    ctx.save();
    ctx.translate(x, y);
    // Mirrored horizontally — the hull/sail/sailor are drawn facing right,
    // but the boat travels left (toward the left bank), so flip it to face
    // the direction of travel. Light still comes from the screen's top
    // left, i.e. from the right in these (mirrored) coordinates.
    ctx.scale(-S, S);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const LX = -1;

    // mast — round wooden pole
    const wood = ctx.createLinearGradient(-6, 0, -2, 0);
    wood.addColorStop(0, '#7a5232');
    wood.addColorStop(1, '#c4925f');
    ctx.fillStyle = wood;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.rect(-6, -47, 4, 44);
    ctx.fill();
    ctx.stroke();

    // pennant at the top, fluttering (towards the stern, the wind is behind)
    const flap = Math.sin(t * 6) * 1.5;
    ctx.fillStyle = '#f06292';
    ctx.beginPath();
    ctx.moveTo(-5, -47);
    ctx.quadraticCurveTo(-10, -46 + flap, -15, -44.5 + flap);
    ctx.quadraticCurveTo(-10, -43 + flap * 0.5, -5, -42);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.stroke();

    // sail — canvas cloth, limp when not pushing, billowed when pushing;
    // shaded from the light edge to the shadowed belly
    const bulge = lerp(7, 21, sailAnim);
    const cloth = ctx.createLinearGradient(-2, 0, -2 + bulge, 0);
    cloth.addColorStop(0, '#fffdf7');
    cloth.addColorStop(1, '#e9dccb');
    ctx.fillStyle = cloth;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-2, -44);
    ctx.quadraticCurveTo(-2 + bulge, -28, -2, -8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // seams
    ctx.strokeStyle = 'rgba(74,51,80,0.25)';
    ctx.lineWidth = 0.8;
    for (const sy of [-34, -22]) {
      ctx.beginPath();
      ctx.moveTo(-2, sy);
      ctx.lineTo(-2 + bulge * (sy === -34 ? 0.4 : 0.42), sy + 1.5);
      ctx.stroke();
    }


    // hull — light deck edge, darker towards the waterline, with a stripe
    const hullPath = () => {
      ctx.beginPath();
      ctx.moveTo(-26, 6);
      ctx.quadraticCurveTo(0, 20, 26, 6);
      ctx.quadraticCurveTo(20, -4, -20, -4);
      ctx.closePath();
    };
    const hull = ctx.createLinearGradient(0, -4, 0, 15);
    hull.addColorStop(0, '#fff6fa');
    hull.addColorStop(1, '#e6aec5');
    ctx.fillStyle = hull;
    hullPath();
    ctx.fill();
    ctx.save();
    hullPath();
    ctx.clip();
    // painted stripe along the side
    ctx.strokeStyle = '#f48fb1';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-27, 3.5);
    ctx.quadraticCurveTo(0, 14.5, 27, 3.5);
    ctx.stroke();
    // water around the bottom: the hull sits in the river
    ctx.fillStyle = 'rgba(92, 195, 234, 0.55)';
    ctx.beginPath();
    ctx.moveTo(-30, 10 - bob * 0.6);
    for (let wx = -30; wx <= 30; wx += 3) ctx.lineTo(wx, 10 - bob * 0.6 + Math.sin(wx * 0.35 + t * 3) * 0.7);
    ctx.lineTo(30, 30);
    ctx.lineTo(-30, 30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    hullPath();
    ctx.stroke();
    // deck rim highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-18, -2.6);
    ctx.quadraticCurveTo(18, -2.6, 22, 4.5);
    ctx.stroke();
    // foam where the water meets the hull
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-24, 10.5 - bob * 0.6);
    ctx.quadraticCurveTo(0, 12 - bob * 0.6, 24, 10.5 - bob * 0.6);
    ctx.stroke();

    // sailor standing on the deck at the stern, holding the sail's rope
    this.#drawSailor(ctx, -15, -3, sailAnim, t, LX, { x: -2 + bulge * 0.45, y: -14 });

    // cargo sheep
    // (at the bow, looking where the boat is going)
    if (hasSheep) this.#drawSheep(ctx, 13, 1, 0.55, { colors: cargo, shadow: false, facing: -1 });

    ctx.restore();
  }

  // The sailor (boat coordinates, facing the bow = +x, feet at (x, y) on
  // the deck): round head with a knitted cap, striped shirt, navy trousers.
  // Holds the sheet (rope) to the sail at `rope` (boat coordinates). While
  // the sail is blown full (sailAnim → 1) both arms go up and the smile
  // opens — cheering. lx: light direction (see ballGradient).
  #drawSailor(ctx, x, y, sailAnim, t, lx, rope) {
    const a = easeInOut(Math.max(0, Math.min(1, sailAnim)));
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';

    // legs and shoes
    ctx.strokeStyle = '#3f5a8a';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-1.5, -5); ctx.lineTo(-1.6, -1.2);
    ctx.moveTo(1.5, -5);  ctx.lineTo(1.8, -1.2);
    ctx.stroke();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 0.8;
    for (const fx of [-1, 2.3]) {
      ctx.fillStyle = ballGradient(ctx, fx, -0.5, 1.9, '#8a6f92', '#5a4262', '#3a2840', lx);
      ctx.beginPath(); ctx.ellipse(fx, -0.5, 1.9, 1, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // upper body: same drawing as before, standing on the legs
    ctx.translate(0, -5.5);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.2;

    // body — striped shirt
    const body = () => { ctx.beginPath(); ctx.ellipse(0, -5, 4.2, 6, 0, 0, Math.PI * 2); };
    ctx.fillStyle = ballGradient(ctx, 0, -5, 6, '#c9e4ff', '#7fb3e6', '#4f86c0', lx);
    body();
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.1;
    for (const sy of [-8, -5, -2]) { ctx.beginPath(); ctx.moveTo(-5, sy); ctx.lineTo(5, sy); ctx.stroke(); }
    ctx.restore();
    body();
    ctx.stroke();

    // arms: at rest the front hand holds the rope and the back arm hangs
    // loosely; with a full sail both go up, wiggling with joy
    const joy = a * Math.sin(t * 9) * 1.2;
    const ropeHand = [lerp(6.5, 5.2, a) + joy * 0.3, lerp(-9, -18.5, a) + joy];
    const backHand = [lerp(-5.5, -5.4, a) - joy * 0.3, lerp(-3, -18.5, a) - joy];
    ctx.strokeStyle = '#7fb3e6';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2.5, -8);  ctx.quadraticCurveTo(lerp(5, 4.5, a), lerp(-8, -12, a), ropeHand[0], ropeHand[1]);
    ctx.moveTo(-2.5, -8); ctx.quadraticCurveTo(lerp(-4.5, -4.5, a), lerp(-6, -12, a), backHand[0], backHand[1]);
    ctx.stroke();
    // the rope from the hand to the sail
    ctx.strokeStyle = 'rgba(122,82,51,0.9)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(ropeHand[0], ropeHand[1]);
    ctx.lineTo(rope.x - x, rope.y - y + 5.5);
    ctx.stroke();
    ctx.fillStyle = '#ffd9b8';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 0.8;
    for (const [hx, hy] of [ropeHand, backHand]) {
      ctx.beginPath(); ctx.arc(hx, hy, 1.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // head
    ctx.fillStyle = ballGradient(ctx, 0, -15, 3.8, '#fff0e2', '#ffd9b8', '#eeb28a', lx);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, -15, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // face (looking towards the bow)
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath(); ctx.arc(1.8, -15.6, 0.55, 0, Math.PI * 2); ctx.fill();
    if (a > 0.5) {
      // big open smile
      ctx.fillStyle = '#7a2f45';
      ctx.beginPath(); ctx.arc(1.7, -14.3, 1.5, 0.05 * Math.PI, 0.95 * Math.PI); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 0.6;
      ctx.stroke();
    } else {
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(1.4, -14.6, 1.6, 0.2 * Math.PI, 0.6 * Math.PI); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(244,143,177,0.55)';
    ctx.beginPath(); ctx.arc(2.6, -13.9, 0.9, 0, Math.PI * 2); ctx.fill();

    // knitted cap with a pompom
    ctx.fillStyle = ballGradient(ctx, 0, -17, 4, '#ff9e9e', '#e85d5d', '#b23b3b', lx);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4, -16);
    ctx.quadraticCurveTo(-4, -21, 0, -21);
    ctx.quadraticCurveTo(4, -21, 4, -16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ballGradient(ctx, 0, -21.6, 1.4, '#ffffff', '#f4eef6', '#d7cbd9', lx);
    ctx.beginPath(); ctx.arc(0, -21.6, 1.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  // ── HUD overlay ─────────────────────────────────────────────────────────────

  #drawCounters(ctx, w, score, timeLeftSecs) {
    const mm = Math.floor(timeLeftSecs / 60);
    const ss = Math.floor(timeLeftSecs % 60).toString().padStart(2, '0');

    const s = this.#s;
    const x = w - 24 * s;

    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';

    ctx.fillStyle = this.#text.soft;
    ctx.font = font(200, 13, s);
    ctx.fillText('Zeit', x, 14 * s);
    ctx.fillStyle = this.#text.ink;
    ctx.font = font(300, 26, s);
    ctx.fillText(`${mm}:${ss}`, x, 30 * s);

    ctx.fillStyle = this.#text.soft;
    ctx.font = font(200, 13, s);
    ctx.fillText('Punkte', x, 70 * s);
    ctx.fillStyle = this.#text.ink;
    ctx.font = font(300, 40, s);
    ctx.fillText(score, x, 86 * s);
    ctx.restore();
  }

  #drawHint(ctx, w, h, text) {
    ctx.save();
    ctx.fillStyle = this.#text.ink;
    ctx.font = font(400, 36, this.#s);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(text, w / 2, h * 0.04);
    ctx.restore();
  }

  // ── State overlays ──────────────────────────────────────────────────────────

  #drawIdle(ctx, w, h) {
    ctx.fillStyle = this.#text.soft;
    ctx.font = font(300, 20, this.#s);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Tippe, um zu starten', w / 2, h * 0.28);
  }

  #drawCountdown(ctx, w, h, elapsed) {
    const cx = w / 2, cy = h * 0.28;
    let label;
    if (elapsed < 1000)      label = '3';
    else if (elapsed < 2000) label = '2';
    else if (elapsed < 3000) label = '1';
    else                     label = 'LOS!';

    ctx.save();
    ctx.fillStyle    = this.#text.ink;
    ctx.font         = font(300, 80, this.#s);
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy);
    ctx.restore();
  }

  #drawGameOver(ctx, w, h, score) {
    const cx = w / 2, cy = h * 0.28;
    ctx.save();
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = this.#text.ink;
    ctx.font         = font(300, 42, this.#s);
    ctx.fillText(`Transportierte Schafe: ${score}`, cx, cy);
    ctx.fillStyle    = this.#text.soft;
    ctx.font         = font(200, 14, this.#s);
    ctx.fillText('Tippe, um nochmal zu spielen', cx, cy + 40 * this.#s);
    ctx.restore();
  }
}

export default RiverCrossingRenderer;
