// Game-logic-only config — shared visuals (river/bank layout, sheep, boat
// size, trees) live in shared/riverCrossing/riverCrossingVisuals.js.
export { STATE } from '../shared/riverCrossing/riverCrossingVisuals.js';

export const CONFIG = {
  // ── Timing ──────────────────────────────────────────────────────────────────
  TARGET_BPM: 10,            // target breathing rhythm: the sun guide and the boat timing (10/min = 3 s out, 3 s in)
  GAME_DURATION_SECS: 300,   // 5 minutes

  // ── Breath / blow detection ────────────────────────────────────────────────
  BLOW_THRESHOLD: 0.40,
  BLOW_HYSTERESIS: 0.05,     // gap between on/off thresholds, avoids flag flicker
  SMOOTH_WINDOW: 16,         // GaussianSmoother window (samples)

  // ── Boat physics ────────────────────────────────────────────────────────────
  // Shared with the tap game: src/shared/riverCrossing/boatPhysics.js (timed
  // from TARGET_BPM — a full crossing 2.5 s, the way back 2.7 s at 10/min).

  // ── Breathing-guide sun ────────────────────────────────────────────────────
  // The sun in the sky shows the breathing rhythm while playing (as in the
  // calibration): it shrinks while breathing out, grows while breathing in,
  // starting with breathing out when the run starts. Rhythm: TARGET_BPM (10/min = 3 s out, 3 s in).
  SUN_BREATH_GUIDE: true,

  // ── Background ──────────────────────────────────────────────────────────────
  CLOUD_COUNT: 5,
  CLOUD_SPEED_PX_S: 16,
};
