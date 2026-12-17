// Shared visual config + state enum for every River Crossing variant
// (breath-controlled, tap-controlled, ...). They all look identical — only
// the input mechanic that drives the boat differs — so this is the one
// place that tunes the shared scene: river/bank layout, boat/sheep size,
// tree count, wave speed. Each game's own _config.js holds only its
// input/physics-specific constants (BLOW_THRESHOLD, TAP_WINDOW_MS, ...).

export const VISUAL_CONFIG = {
  // ── Layout ──────────────────────────────────────────────────────────────
  RIVER_TOP_RATIO:        0.52,
  RIVER_BOTTOM_RATIO:     0.80,
  RIVER_LEFT_BANK_RATIO:  0.21,
  RIVER_RIGHT_BANK_RATIO: 0.21,

  // ── Sheep ───────────────────────────────────────────────────────────────
  SHEEP_COUNT_RIGHT:    4,   // always-available flock on the right bank
  SHEEP_MAX_SHOWN_LEFT: 24,  // cap on delivered-sheep icons drawn on the left bank
  SHEEP_SCALE: 1.35,
  // Sheep on the banks wander slowly, mostly sideways. Each sheep gets its
  // own random pace within the period range; the sideways range is also
  // capped by the meadow's width, so sheep never leave their bank.
  SHEEP_WANDER_X_PX:     26,        // max sideways distance from home (each way, before SHEEP_SCALE)
  SHEEP_WANDER_Y_PX:     3,         // small up/down sway
  SHEEP_WANDER_PERIOD_S: [9, 20],   // slowest/fastest back-and-forth cycle

  // ── Breathing-guide sun (games with SUN_BREATH_GUIDE on) ─────────────────
  // Radius as a fraction of the canvas's shorter side: fully breathed out
  // (small) vs. fully breathed in (big). The plain sun is 0.055.
  GUIDE_SUN_MIN_R: 0.045,
  GUIDE_SUN_MAX_R: 0.085,

  // ── Day cycle ───────────────────────────────────────────────────────────
  // One run = one day: the sun rises low on the left (morning light), climbs
  // to the top of an arc at half time (midday blue, sun slightly bigger) and
  // sinks to low on the right (sundown → early night at the end). It stays
  // fully visible for the whole run — in the breath game it's the breathing
  // guide — and only sets behind the river once the run is over. Sky colors
  // and the scene tint: DAY_KEYS in RiverCrossingRenderer.js.
  DAY_CYCLE: true,
  DAY_SUN_X: [0.28, 0.72],   // arc start/end, fraction of canvas width (over the river, clear of the bank trees)
  DAY_SUN_NOON_Y: 0.2,       // sun centre at noon, fraction of canvas height (moved down if the rays wouldn't fit)
  DAY_SUN_NOON_GROWTH: 0.2,  // the sun is this much bigger at noon than low on the horizon
  DAY_SET_S: 3,              // after the run: seconds for the sun to set and night to fall

  // ── Boat / sailor size ──────────────────────────────────────────────────
  BOAT_SCALE: 2.8,

  // ── Scenery ─────────────────────────────────────────────────────────────
  WAVE_SPEED: 2.6,           // phase rate for the traveling river-wave pattern (a bit faster = stronger-looking current)
  TREE_COUNT_PER_BANK: 6,    // scattered along each bank's treeline
  TREE_SCALE: [0.55, 2.6],   // smallest/largest tree (sizes vary a lot: a few big trees, more small ones)
  FISH_COUNT: 6,             // small decorative fish swimming back and forth in the water
};

export const STATE = {
  IDLE:      'idle',
  COUNTDOWN: 'countdown',
  PLAYING:   'playing',
  GAME_OVER: 'game_over',
};
