// Game-logic-only config — shared visuals (river/bank layout, sheep, boat
// size, trees) live in shared/riverCrossing/riverCrossingVisuals.js. Same
// scene and boat physics as trainingGame (River Crossing), but the boat is
// pushed by rapid tapping instead of blowing into the mic.
export { STATE } from '../shared/riverCrossing/riverCrossingVisuals.js';

export const CONFIG = {
  // ── Timing ──────────────────────────────────────────────────────────────────
  GAME_DURATION_SECS: 300,   // 5 minutes

  // ── Tap detection ────────────────────────────────────────────────────────────
  // "Pushing" is true whenever at least TAP_COUNT_THRESHOLD taps have landed
  // within the last TAP_WINDOW_MS — i.e. a sustained fast-tap rate, not just
  // any single tap. No separate on/off hysteresis is needed here (unlike the
  // breath version's BLOW_HYSTERESIS) — the boat's own coast momentum below
  // already smooths out the transition when tapping lets up.
  TAP_WINDOW_MS: 450,
  TAP_COUNT_THRESHOLD: 3,    // ~6.7 taps/sec sustained to stay "pushing"

  // ── Boat physics ────────────────────────────────────────────────────────────
  // Same physics and pacing as the breath game (shared:
  // src/shared/riverCrossing/boatPhysics.js), timed from PACE_BPM — keep it
  // equal to trainingGame's TARGET_BPM so both conditions play at the same
  // pace: a full crossing 2.5 s of sustained tapping, the way back 2.7 s.
  PACE_BPM: 10,

  // ── Breathing-guide sun ────────────────────────────────────────────────────
  // The sun in the sky shows the breathing rhythm while playing (as in the
  // calibration): it shrinks while breathing out, grows while breathing in,
  // starting with breathing out when the run starts. Rhythm: PACE_BPM.
  // Off in this control version: a breathing cue here would make the control
  // condition a paced-breathing intervention too. On → same sun as the breath game.
  SUN_BREATH_GUIDE: false,

  // ── Background ──────────────────────────────────────────────────────────────
  CLOUD_COUNT: 5,
  CLOUD_SPEED_PX_S: 16,
};
