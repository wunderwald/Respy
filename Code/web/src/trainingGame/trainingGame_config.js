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
  // Timed from the target breathing rhythm (the sun): a sustained exhale
  // crosses the river a little before the sun's breath-out ends, and once the
  // sheep is delivered, the boat drifts back a little before the sun's
  // breath-in ends. The boat stops at both banks, so a child following the
  // sun delivers exactly one sheep per breath, and after an interrupted
  // crossing the game is back in step with the sun within one breath. The
  // slacks leave room for late reactions and slightly short breaths; they
  // also let a child breathing a bit faster than the sun score a bit more
  // (with 0.5/0.3: up to ~11.5 breaths/min).
  CROSSING_SLACK_S: 0.5,     // full crossing = (exhale time − this) of sustained blowing: 2.5 s at 10/min
  RETURN_SLACK_S: 0.3,       // empty boat back = (inhale time − this) of not blowing: 2.7 s at 10/min
  // A pause mid-crossing (sheep on board) only lets the boat drift back
  // gently, relative to the forward speed — forgiving for short breaks.
  CURRENT_SPEED_FACTOR: 0.65,
  // The boat's velocity eases toward its target rather than snapping
  // instantly — ramping up to full forward speed stays snappy (small tau),
  // but decaying away once blowing stops is slow (large tau), so the boat
  // keeps coasting forward for a moment instead of immediately reversing on
  // every brief dip below BLOW_THRESHOLD. The speeds above are computed so
  // the crossing/return times include this easing.
  BOAT_ACCEL_TAU_SECS: 0.15,
  BOAT_COAST_TAU_SECS: 0.9,

  // ── Breathing-guide sun ────────────────────────────────────────────────────
  // The sun in the sky shows the breathing rhythm while playing (as in the
  // calibration): it shrinks while breathing out, grows while breathing in,
  // starting with breathing out when the run starts. Rhythm: TARGET_BPM (10/min = 3 s out, 3 s in).
  SUN_BREATH_GUIDE: true,

  // ── Background ──────────────────────────────────────────────────────────────
  CLOUD_COUNT: 5,
  CLOUD_SPEED_PX_S: 16,
};
