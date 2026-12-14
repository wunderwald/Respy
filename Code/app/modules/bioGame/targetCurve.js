// The breath target curve: one formula for the stars and the logged targetY
// (bioGame.js) and for the dashed debug overlay (bioGame_renderer.js).
//
// A sine around the middle of the play area (normalized 0–1). `height` scales
// its swing: 1 = 0.05–0.95, the full play area (Target / Regulation); less in
// Control, which asks for shallower breaths (see #curveHeight in bioGame.js).

export const CURVE_AMPLITUDE = 0.45;   // swing around 0.5 at height 1

/**
 * @param {number} t       seconds (block time)
 * @param {number} bpm     curve rate
 * @param {number} height  swing as a fraction of the full curve (0–1]
 */
export function targetCurveY(t, bpm, height = 1) {
  return 0.5 + CURVE_AMPLITUDE * height * Math.sin(2 * Math.PI * (t / (60 / bpm)));
}
