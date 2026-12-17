// Boat physics shared by every River Crossing variant (breath, tap, ...), so
// all of them have exactly the same pacing — only what counts as "pushing"
// (blowing, fast tapping) differs.
//
// Timed from a breathing rhythm (bpm; the breath game's TARGET_BPM, the
// sun): sustained pushing crosses the river a little before the rhythm's
// breath-out ends, and once the sheep is delivered, the boat drifts back a
// little before the breath-in ends. The boat stops at both banks, so
// following the rhythm delivers exactly one sheep per breath, and after an
// interrupted crossing the game is back in step within one breath. The
// slacks leave room for late reactions and slightly short pushes; they also
// let a faster pace score a bit more (with 0.5/0.3 at 10/min: up to ~11.5/min).

export const BOAT_CONFIG = {
  CROSSING_SLACK_S: 0.5,      // full crossing = (half breath − this) of sustained pushing: 2.5 s at 10/min
  RETURN_SLACK_S: 0.3,        // empty boat back = (half breath − this) of not pushing: 2.7 s at 10/min
  // A pause mid-crossing (sheep on board) only lets the boat drift back
  // gently, relative to the forward speed — forgiving for short breaks.
  CURRENT_SPEED_FACTOR: 0.65,
  // The boat's velocity eases toward its target rather than snapping
  // instantly — ramping up to full forward speed stays snappy (small tau),
  // but decaying away once pushing stops is slow (large tau), so the boat
  // keeps coasting forward for a moment instead of immediately reversing on
  // every brief dip. The speeds are computed so the crossing/return times
  // include this easing.
  BOAT_ACCEL_TAU_SECS: 0.15,
  BOAT_COAST_TAU_SECS: 0.9,
};

/**
 * Top speed (river widths/s) at which a boat starting at rest, easing
 * towards it with time constant tau, covers the whole river in tripS seconds:
 * distance(t) = v · (t − tau · (1 − e^(−t/tau))).
 */
function speedForTrip(tripS, tau) {
  return 1 / (tripS - tau * (1 - Math.exp(-tripS / tau)));
}

/** Speeds (river widths/s) and trip times for a rhythm of `bpm` breaths/min. */
export function boatSpeeds(bpm) {
  const half = 30 / bpm; // (60 / bpm) / 2
  const crossingS = half - BOAT_CONFIG.CROSSING_SLACK_S;
  const returnS = half - BOAT_CONFIG.RETURN_SLACK_S;
  const forward = speedForTrip(crossingS, BOAT_CONFIG.BOAT_ACCEL_TAU_SECS);
  return {
    crossingS,
    returnS,
    forward,                                             // while pushing
    current: forward * BOAT_CONFIG.CURRENT_SPEED_FACTOR, // not pushing, sheep on board (gentle drift)
    back: speedForTrip(returnS, BOAT_CONFIG.BOAT_COAST_TAU_SECS), // not pushing, sheep delivered
  };
}

/**
 * One physics step. `boat` = { pos, vel } (pos 0 = start bank, 1 = far bank),
 * updated in place.
 */
export function stepBoat(boat, { pushing, hasSheep, dt }, speeds) {
  // Momentum: velocity eases toward its target. Not pushing: with the sheep
  // on board the current only drifts the boat back gently; once it's
  // delivered, the boat heads back within one breath in.
  const targetVel = pushing ? speeds.forward : -(hasSheep ? speeds.current : speeds.back);
  const tau = pushing ? BOAT_CONFIG.BOAT_ACCEL_TAU_SECS : BOAT_CONFIG.BOAT_COAST_TAU_SECS;
  boat.vel += (targetVel - boat.vel) * (1 - Math.exp(-dt / tau));
  boat.pos = Math.max(0, Math.min(1, boat.pos + boat.vel * dt));
  // The boat stops at the banks: no momentum is stored while pushed against
  // one, so the next trip always starts from rest, in step with the breath
  // that starts it.
  if (boat.pos >= 1) boat.vel = Math.min(0, boat.vel);
  if (boat.pos <= 0) boat.vel = Math.max(0, boat.vel);
}

/** The boat setup, for the run data. */
export function boatInfo(bpm) {
  const s = boatSpeeds(bpm);
  const r = (x) => Number(x.toFixed(6));
  return {
    ...BOAT_CONFIG,
    pace_bpm: bpm,
    crossing_s: r(s.crossingS),
    return_s: r(s.returnS),
    forward_speed_pos_per_s: r(s.forward),
    current_speed_pos_per_s: r(s.current),
    return_speed_pos_per_s: r(s.back),
  };
}
