import { VISUAL_CONFIG as CONFIG, STATE } from './riverCrossingVisuals.js';
import { uiScale, font } from '../ui/canvasText.js';
import { drawSun, easeInOut, breathGuidePhase } from './sun.js';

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

// Pastel wool color of sheep number k (every sheep on both banks has its own
// k). Hues step by the golden angle, so any run of consecutive sheep is
// spread around the color wheel; greens (hue 80–160) are skipped so no sheep
// blends into the meadow. The face is a slightly deeper shade of the wool.
function sheepColors(k) {
  const hue = (160 + ((k * 137.508) % 280)) % 360;
  const light = k % 2 ? 84 : 89;
  return { wool: `hsl(${hue.toFixed(0)} 75% ${light}%)`, face: `hsl(${hue.toFixed(0)} 60% ${light - 9}%)` };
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

  constructor(container) {
    container.innerHTML = '<canvas id="game-canvas"></canvas>';
    this.#canvas = container.querySelector('#game-canvas');
    this.#ctx = this.#canvas.getContext('2d');

    this.#rightSheepScatter = RiverCrossingRenderer.#makeScatter(CONFIG.SHEEP_COUNT_RIGHT, 0);
    this.#leftSheepScatter  = RiverCrossingRenderer.#makeScatter(CONFIG.SHEEP_MAX_SHOWN_LEFT, CONFIG.SHEEP_COUNT_RIGHT);
    this.#leftTrees  = RiverCrossingRenderer.#makeTrees(CONFIG.TREE_COUNT_PER_BANK);
    this.#rightTrees = RiverCrossingRenderer.#makeTrees(CONFIG.TREE_COUNT_PER_BANK);
    this.#fish = RiverCrossingRenderer.#makeFish(CONFIG.FISH_COUNT);
  }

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
    return Array.from({ length: count }, (_, i) => ({
      t: count === 1 ? 0.5 : i / (count - 1),
      jitter: (Math.random() - 0.5) * 0.7,     // x jitter, as a fraction of tree spacing
      scale: 1.0 + Math.random() * 1.1,        // varied sizes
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

  /**
   * @param {object} d
   * @param {object} [d.breathGuide]  set when the sun shows the breathing
   *   rhythm: { exhaleS, inhaleS, t } — t = seconds since the guide started
   *   (null while not playing: the sun then rests at full size). Omitted:
   *   the plain small sun in the corner.
   * @param {number} [d.breathLevel]  0..1 live breath level, lengthens the
   *   guide sun's rays (breath game only)
   */
  draw({ state, countdownElapsed, score, timeLeftSecs, boatPos, hasSheep, sailAnim, clouds, now, hint,
         breathGuide = null, breathLevel = 0 }) {
    const ctx = this.#ctx;
    const w = this.#canvas.width;
    const h = this.#canvas.height;
    if (!w || !h) return;

    this.#s = uiScale(w, h); // text/HUD scale for this frame
    const layout = this.#layout(w, h);

    this.#drawBackground(ctx, w, h, layout.riverTop);
    if (breathGuide) {
      // in front of the clouds, so they never hide the breathing guide
      this.#drawClouds(ctx, clouds);
      this.#drawGuideSun(ctx, w, h, now, breathGuide, breathLevel);
    } else {
      this.#drawSun(ctx, w, h, now);
      this.#drawClouds(ctx, clouds);
    }
    this.#drawRiver(ctx, layout, now);
    this.#drawFish(ctx, layout, now);
    this.#drawBank(ctx, layout, 'left');
    this.#drawBank(ctx, layout, 'right');
    this.#drawSheepFlock(ctx, layout, score, now);
    const cargo = this.#leftSheepScatter[score % CONFIG.SHEEP_MAX_SHOWN_LEFT].colors;
    this.#drawBoat(ctx, layout, { boatPos, hasSheep, sailAnim, now, cargo });
    this.#drawCounters(ctx, w, score, timeLeftSecs);

    // Optional per-game caption shown only while actually playing — e.g. the
    // tap game's "Tap as fast as you can!" reminder. The breath game simply
    // doesn't pass one, so nothing is drawn here for it.
    if (state === STATE.PLAYING && hint) {
      this.#drawHint(ctx, w, h, hint);
    }

    switch (state) {
      case STATE.IDLE:      return this.#drawIdle(ctx, w, h);
      case STATE.COUNTDOWN: return this.#drawCountdown(ctx, w, h, countdownElapsed);
      case STATE.GAME_OVER: return this.#drawGameOver(ctx, w, h, score);
    }
  }

  #layout(w, h) {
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
    };
  }

  // ── Background ──────────────────────────────────────────────────────────────

  #drawBackground(ctx, w, h, horizonY) {
    const g = ctx.createLinearGradient(0, 0, 0, horizonY);
    g.addColorStop(0,    COLORS.skyTop);
    g.addColorStop(0.65, COLORS.skyTop);
    g.addColorStop(1,    COLORS.bg);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // A simple smiling sun, anchored in the top-left corner (clear of the
  // time/score counters, which live top-right) but bouncing very softly in
  // place.
  #drawSun(ctx, w, h, now) {
    const t = now / 1000;
    const r  = Math.min(w, h) * 0.055;
    const cx = w * 0.10 + Math.sin(t * 0.35) * r * 0.12;
    const cy = h * 0.12 + Math.sin(t * 0.5 + 1.3) * r * 0.18;

    drawSun(ctx, cx, cy, r, { ink: COLORS.ink });
  }

  // The sun as breathing guide — same animation as in the calibration: it
  // shrinks with an "o" mouth while breathing out and grows smiling while
  // breathing in. Bigger range than the plain sun, so it sits a bit further
  // in from the corner; the radius is eased so switching between resting
  // (not playing) and guiding never jumps.
  #sunR = null;
  #sunLastNow = null;

  #drawGuideSun(ctx, w, h, now, guide, level) {
    const m = Math.min(w, h);
    const rMin = m * CONFIG.GUIDE_SUN_MIN_R;
    const rMax = m * CONFIG.GUIDE_SUN_MAX_R;

    let target = rMax * (1 + 0.03 * Math.sin(now / 400)); // resting: full size, gentle pulse
    let mouth = 'smile';
    if (guide.t != null) {
      const { phase, p } = breathGuidePhase(guide.t, guide.exhaleS, guide.inhaleS);
      if (phase === 'out') { target = lerp(rMax, rMin, easeInOut(p)); mouth = 'blow'; }
      else target = lerp(rMin, rMax, easeInOut(p));
    }
    const dt = this.#sunLastNow == null ? 0 : Math.min(0.1, (now - this.#sunLastNow) / 1000);
    this.#sunLastNow = now;
    this.#sunR = this.#sunR == null ? target : this.#sunR + (target - this.#sunR) * (1 - Math.exp(-dt / 0.08));
    const r = this.#sunR;

    // Room for the longest rays (≈1.95 r at full breath level) at full size.
    const reach = rMax * 2;
    const t = now / 1000;
    const cx = Math.max(w * 0.10, reach) + Math.sin(t * 0.35) * r * 0.06;
    const cy = Math.max(h * 0.12, reach) + Math.sin(t * 0.5 + 1.3) * r * 0.08;
    drawSun(ctx, cx, cy, r, {
      ink: COLORS.ink,
      lineScale: Math.max(1, r / 40),
      mouth,
      rayBoost: Math.max(0, Math.min(1, level)),
    });
  }

  #drawClouds(ctx, clouds) {
    if (!clouds) return;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COLORS.inkFaint;
    ctx.lineWidth = 2;
    for (const c of clouds) {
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

  #drawRiver(ctx, layout, now) {
    const { riverTop, riverLeftX, riverRightX, groundBottom } = layout;

    // The water fills all the way to the bottom of the screen (deeper than
    // the visible wave band, where the boat actually sails).
    ctx.fillStyle = COLORS.river;
    ctx.fillRect(riverLeftX, riverTop, riverRightX - riverLeftX, groundBottom - riverTop);

    // waves travel left → right, matching the current direction — spanning
    // the full water depth now that it reaches the bottom of the screen.
    ctx.strokeStyle = COLORS.inkSoft;
    ctx.lineWidth = 1.5;
    const t = now / 1000;
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const y = lerp(riverTop + 10, groundBottom - 10, (r + 0.5) / rows);
      ctx.beginPath();
      for (let x = riverLeftX; x <= riverRightX; x += 5) {
        const py = y + Math.sin(x * 0.05 - t * CONFIG.WAVE_SPEED + r * 1.7) * 3;
        if (x === riverLeftX) ctx.moveTo(x, py); else ctx.lineTo(x, py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(riverLeftX, riverTop);  ctx.lineTo(riverLeftX, groundBottom);
    ctx.moveTo(riverRightX, riverTop); ctx.lineTo(riverRightX, groundBottom);
    ctx.stroke();
  }

  // Small minimalist pink/purple fish, swimming back and forth across the
  // water (turning around at each edge) at their own randomized depth/speed.
  #drawFish(ctx, layout, now) {
    const { riverLeftX, riverRightX, riverTop, groundBottom } = layout;
    const margin = 24;
    const yTop = riverTop + 16;
    const yBottom = groundBottom - 16;
    const t = now / 1000;

    for (const f of this.#fish) {
      const cycle = ((f.startT + t * f.speed) % 1 + 1) % 1;
      const goingRight = cycle < 0.5;
      const pos = goingRight ? cycle * 2 : 2 - cycle * 2; // 0 -> 1 -> 0

      const fx = lerp(riverLeftX + margin, riverRightX - margin, pos);
      const fy = lerp(yTop, yBottom, f.laneT) + Math.sin(t * 0.9 + f.bobPhase) * 4;

      this.#drawOneFish(ctx, fx, fy, f.scale, goingRight, f.color, t + f.bobPhase);
    }
  }

  #drawOneFish(ctx, x, y, scale, facingRight, color, tailPhase) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facingRight ? scale : -scale, scale);
    ctx.lineWidth = 1.2;

    const wag = Math.sin(tailPhase * 4.5) * 4;
    ctx.fillStyle = color;
    ctx.strokeStyle = COLORS.ink;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(-15, -5 + wag);
    ctx.lineTo(-15, 5 + wag);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.arc(4, -1, 1.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ── Banks ───────────────────────────────────────────────────────────────────

  #drawBank(ctx, layout, side) {
    const { w, riverTop, riverRightX, riverLeftX, groundBottom } = layout;
    const x0 = side === 'left' ? 0 : riverRightX;
    const x1 = side === 'left' ? riverLeftX : w;

    ctx.fillStyle = COLORS.bank;
    ctx.fillRect(x0, riverTop, x1 - x0, groundBottom - riverTop);

    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, riverTop);
    ctx.lineTo(x1, riverTop);
    ctx.stroke();

    const trees = side === 'left' ? this.#leftTrees : this.#rightTrees;
    const plotW = x1 - x0;
    const step = plotW / trees.length;
    for (const tree of trees) {
      const tx = x0 + plotW * 0.08 + tree.t * plotW * 0.84 + tree.jitter * step;
      this.#drawTree(ctx, tx, riverTop - 2, tree.scale);
    }
  }

  // Brown trunk, green canopy — a deliberate spot of color against the
  // otherwise monochrome-ink line art.
  #drawTree(ctx, x, groundY, scale = 1) {
    const trunkH  = 24 * scale;
    const canopyR = 15 * scale;

    ctx.strokeStyle = '#7a5233';
    ctx.lineWidth = Math.max(1.5, 3 * scale);
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(x, groundY - trunkH);
    ctx.stroke();

    ctx.fillStyle = '#7fcf6e';
    ctx.strokeStyle = '#4a9a46';
    ctx.lineWidth = Math.max(1.2, 2 * scale);
    ctx.beginPath();
    ctx.arc(x, groundY - trunkH - canopyR * 0.55, canopyR, 0, Math.PI * 2);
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
  #drawSheep(ctx, x, y, scale = 1, { facing = 1, step = 0, colors = null } = {}) {
    ctx.save();
    ctx.translate(x, y - Math.abs(step) * 0.8 * scale); // slight bob while walking
    ctx.scale(scale * facing, scale);
    ctx.strokeStyle = COLORS.ink;
    ctx.fillStyle = colors?.wool ?? COLORS.bg;
    ctx.lineWidth = 1.6;

    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = colors?.face ?? COLORS.bg;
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
    const margin = 26 * CONFIG.BOAT_SCALE;
    const x = lerp(riverRightX - margin, riverLeftX + margin, boatPos);
    const y = riverY + Math.sin(now / 500) * 2;

    ctx.save();
    ctx.translate(x, y);
    // Mirrored horizontally — the hull/sail/sailor are drawn facing right,
    // but the boat travels left (toward the left bank), so flip it to face
    // the direction of travel.
    ctx.scale(-CONFIG.BOAT_SCALE, CONFIG.BOAT_SCALE);
    ctx.strokeStyle = COLORS.ink;
    ctx.fillStyle = COLORS.bg;
    ctx.lineWidth = 2;

    // hull
    ctx.beginPath();
    ctx.moveTo(-26, 6);
    ctx.quadraticCurveTo(0, 20, 26, 6);
    ctx.quadraticCurveTo(20, -4, -20, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // mast
    ctx.beginPath();
    ctx.moveTo(-4, -4);
    ctx.lineTo(-4, -46);
    ctx.stroke();

    // sail — flat/limp when not pushing, billowed when pushing
    const bulge = lerp(2, 20, sailAnim);
    ctx.beginPath();
    ctx.moveTo(-4, -44);
    ctx.quadraticCurveTo(-4 + bulge, -28, -4, -8);
    ctx.closePath();
    ctx.fillStyle = `rgba(74,51,80,${lerp(0.02, 0.08, sailAnim)})`;
    ctx.fill();
    ctx.stroke();

    // sailor (simple stick figure)
    ctx.beginPath();
    ctx.arc(8, -12, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, -8);  ctx.lineTo(8, 0);
    ctx.moveTo(8, -5);  ctx.lineTo(2, -2);
    ctx.moveTo(8, -5);  ctx.lineTo(14, -2);
    ctx.moveTo(8, 0);   ctx.lineTo(4, 5);
    ctx.moveTo(8, 0);   ctx.lineTo(12, 5);
    ctx.stroke();

    // cargo sheep
    if (hasSheep) this.#drawSheep(ctx, -10, 1, 0.55, { colors: cargo });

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

    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = font(200, 13, s);
    ctx.fillText('Zeit', x, 14 * s);
    ctx.fillStyle = COLORS.ink;
    ctx.font = font(300, 26, s);
    ctx.fillText(`${mm}:${ss}`, x, 30 * s);

    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = font(200, 13, s);
    ctx.fillText('Punkte', x, 70 * s);
    ctx.fillStyle = COLORS.ink;
    ctx.font = font(300, 40, s);
    ctx.fillText(score, x, 86 * s);
    ctx.restore();
  }

  #drawHint(ctx, w, h, text) {
    ctx.save();
    ctx.fillStyle = COLORS.ink;
    ctx.font = font(400, 36, this.#s);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(text, w / 2, h * 0.04);
    ctx.restore();
  }

  // ── State overlays ──────────────────────────────────────────────────────────

  #drawIdle(ctx, w, h) {
    ctx.fillStyle = COLORS.inkSoft;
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
    ctx.fillStyle    = COLORS.ink;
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
    ctx.fillStyle    = COLORS.ink;
    ctx.font         = font(300, 42, this.#s);
    ctx.fillText(`Transportierte Schafe: ${score}`, cx, cy);
    ctx.fillStyle    = COLORS.inkSoft;
    ctx.font         = font(200, 14, this.#s);
    ctx.fillText('Tippe, um nochmal zu spielen', cx, cy + 40 * this.#s);
    ctx.restore();
  }
}

export default RiverCrossingRenderer;
