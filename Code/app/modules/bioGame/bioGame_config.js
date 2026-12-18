export const CONFIG = {
  // ── Experiment ───────────────────────────────────────────────────────────
  SUBJECT_CODE:          'TEST',
  GROUP:                 'slow',   // 'slow' (Target) | 'natural' (Control) | 'regulation' (Regulation — same as 'slow')
  // Age profiles (the experimenter's "age" switch; AGE_PROFILE is its
  // initial setting):
  //   slowBpm     the Target / Regulation curve's rate
  //   range       valid natural BPM: the subject's Resting-baseline estimate
  //               is used if it lies inside; otherwise (none found, or out of
  //               range — the experimenter UI then warns) `defaultBpm`
  //   defaultBpm  natural BPM when no usable estimate exists
  AGE_PROFILE:           'child',
  AGE_PROFILES: {
    child: { label: 'Child', slowBpm: 10, range: [12, 16], defaultBpm: 14 },
    adult: { label: 'Adult', slowBpm: 6,  range: [10, 20], defaultBpm: 14 },
  },
  // Breath depth: the "depth factor" is natural BPM ÷ slowBpm, kept between 1
  // and MAX_DEPTH_FACTOR. The Control curve is drawn at 1 / depth factor of
  // the slow curve's height, on a range of the calibrated span × depth factor,
  // so it asks for the natural (calibrated) depth, and both curves are equally
  // steep at their steepest. The slow tasks set no depth: their range follows
  // the participant (see "Signal range" below), so the factor only shapes the
  // Control task.
  MAX_DEPTH_FACTOR:      2.5,
  // Hard limits of the natural-BPM field: a typed value outside the profile's
  // `range` (but inside these) is allowed with a warning; outside these (or
  // empty), Start stays disabled.
  NATURAL_BPM_INPUT_RANGE: [6, 22],
  SHOW_CURVE:            false,
  SHOW_TIMER:            false, // time-left bar (top right) on the participant screen — hidden; true shows it again
  DATA_DIR:              'output_data/bio_game', // do not change
  SEND_MARKERS:          true,
  MARKER_STREAM_URL:     'ws://localhost:9001',

  // ── Timing ───────────────────────────────────────────────────────────────
  BLOCK_DURATION_SECS:   300,   // 5 minutes per block
  NUM_BLOCKS:            1,     // one game = the whole task (the code still supports more: intermission between games)
  CALIBRATION_SECS:      30,
  // Optional second calibration-like phase after the last game (the
  // experimenter's "post-calibration" switch). Same length as the first
  // calibration ("cal secs"); changes nothing in the game — it only
  // records the breath signal (postCalibration.csv), its range and markers.
  POST_CALIBRATION:      false,
  POSTCAL_FLUSH_COUNT:   500,   // post-calibration rows buffered before a write (one row per sample)
  COUNTDOWN_SECS:        3.75,  // 3 + 2 + 1 + GO! each 1s, GO 0.75s

  // TODO: measure real min/max from pilot recordings and replace these placeholders
  DEFAULT_CAL_RANGE:     [0.2, 0.8],  // used if the experimenter chooses "use default" after a failed calibration

  // ── Signal range ─────────────────────────────────────────────────────────
  // The breath range mapped onto the play area (bottom → top). It differs
  // between the tasks:
  //
  // Target / Regulation ('slow', 'regulation'): follows the participant's own
  // breathing — starts at the calibrated range, then follows the 5th/95th
  // percentiles of the last RANGE_WINDOW_SECS, eased with
  // RANGE_TIME_CONSTANT_SECS, never narrower than RANGE_MIN_SPAN_FRACTION ×
  // the calibrated span (AdaptiveRange in calibration.js). Whatever depth they
  // breathe at fills the curve: the game neither asks for deeper breaths than
  // they choose nor holds anyone back from breathing deeper.
  RANGE_ADAPT:              true,  // false = keep the calibrated range for the whole session
  RANGE_WINDOW_SECS:        60,    // rolling window the 5th/95th percentiles are taken over
  RANGE_TIME_CONSTANT_SECS: 10,    // how quickly the range follows that window
  RANGE_MIN_SPAN_FRACTION:  0.3,   // range never narrows below this fraction of the calibrated span
  //
  // Control ('natural'): about the natural breath depth —
  //   span   = starts at calibrated span × depth factor (MAX_DEPTH_FACTOR
  //            above), so the Control curve (1 / depth factor tall) asks for
  //            the calibrated depth. It then follows the participant's own
  //            depth (× depth factor) like the slow tasks' range — same window
  //            and easing — but only within RANGE_CONTROL_SPAN_MIN …
  //            RANGE_CONTROL_SPAN_MAX × that starting span: a too-wide or
  //            too-narrow calibration gets corrected, yet breathing well deeper
  //            than the calibration still overshoots the curve. Tight upward,
  //            generous downward, as Control should keep depth near resting.
  //   centre = follows slow drift of the signal (belt slip, posture): the
  //            midpoint of the 5th/95th percentiles over the last
  //            RANGE_CENTRE_WINDOW_PERIODS curve periods, eased with
  //            RANGE_CENTRE_TIME_CONSTANT_PERIODS (CentreTracker in calibration.js).
  RANGE_CONTROL_SPAN_ADAPT:           true,  // false = span fixed at calibrated span × depth factor
  RANGE_CONTROL_SPAN_MIN:             0.5,   // asked depth never below 0.5 × the calibrated depth
  RANGE_CONTROL_SPAN_MAX:             1.3,   // … nor above 1.3 ×
  RANGE_FOLLOW_CENTRE:                true,  // false = keep the calibrated centre for the whole session
  RANGE_CENTRE_WINDOW_PERIODS:        1.5,   // window length, in curve periods (≥ 1 breath)
  RANGE_CENTRE_TIME_CONSTANT_PERIODS: 0.25,  // easing time constant, in curve periods

  // ── Avatar ───────────────────────────────────────────────────────────────
  AVATAR_X_RATIO:        0.20,  // fixed x as fraction of canvas width
  // (The fish's size comes only from AVATAR_STRESS_SIZE_MIN/MAX below.)
  // Nose tilt follows the fish's vertical speed, eased with this time
  // constant. Short, so the fish turns as soon as the breath turns (was 0.18).
  AVATAR_TILT_SECS:      0.05,

  // ── Stress mechanic ───────────────────────────────────────────────────────
  // Collects grow the fish and speed up the scroll, misses shrink and slow
  // them — visual feedback only: the hit tolerance doesn't follow the fish's
  // size (see HIT_TOLERANCE).
  AVATAR_STRESS_SIZE_MIN: 0.03,  // smallest avatar height (all misses)
  AVATAR_STRESS_SIZE_MAX: 0.26,  // largest avatar height (all collects)
  AVATAR_STRESS_INIT:    0.5,   // starting stress norm (0–1)
  STRESS_GROW_STEP:      0.06,  // norm added per collect
  STRESS_SHRINK_STEP:    0.04,  // norm removed per miss
  SPEED_GROW_STEP:       0.06,  // scroll-speed norm added per collect
  SPEED_SHRINK_STEP:     0.04,  // scroll-speed norm removed per miss
  SCROLL_SPEED_MIN:      0.07,  // min item scroll speed (canvas widths/sec)
  SCROLL_SPEED_MAX:      0.22,  // max item scroll speed
  SCROLL_SPEED_INIT:     0.5,   // starting speed norm (0–1)
  BG_SCROLL_FACTOR:      0.38,  // bg scroll speed = item speed × factor

  // ── Items ─────────────────────────────────────────────────────────────────
  ITEM_SPAWN_MIN_MS:     400,
  ITEM_SPAWN_MAX_MS:     900,
  ITEM_SIZE_RATIO:       0.045, // size as fraction of canvas height
  // A star is collected when, as it reaches the fish, the fish is within
  // ±HIT_TOLERANCE × the curve's swing (its amplitude: 0.45 of the play area
  // × the curve height) of the star's height. Generous on purpose — roughly
  // following the curve collects nearly every star — and the same fraction of
  // the curve in every task, so Control's smaller curve is no easier or harder.
  // Fixed for the session: it no longer grows with the fish, which had let a
  // fish parked mid-screen collect nearly every star. In the pilot replay,
  // 0.7 collects a median ~95 % of stars when following the curve (both tasks),
  // ~50 % for a fish that doesn't move.
  HIT_TOLERANCE:         0.7,

  // ── Background ───────────────────────────────────────────────────────────
  BG_TEX_WIDTH:          2048,  // offscreen texture width (seamlessly tiling)
  BG_TEX_HEIGHT:         512,

  // ── Simulation / data recording ──────────────────────────────────────────
  // Gameplay advances in fixed steps of 1/SIM_FPS s, kept in sync with the
  // wall clock; each step is one frame-data row. Drawn frames are
  // interpolated between steps, so any display refresh rate looks smooth.
  SIM_FPS:               60,
  FRAME_FLUSH_COUNT:     600,   // flush after this many buffered rows (10 s at 60 fps)

  // Dropped-frame warning: rendered frames ÷ simulated steps (capped at 1)
  // below FRAME_DROP_WARN_RATIO for FRAME_DROP_WARN_SECS seconds in a row
  // warns the experimenter and logs 'frame_drop_warning' to eventData.csv.
  FRAME_DROP_WARN_RATIO: 0.9,
  FRAME_DROP_WARN_SECS:  3,
};

export const STATE = {
  IDLE:         'idle',
  CALIBRATING:  'calibrating',
  INSTRUCTIONS_CAL:  'instructions_cal',   // explanation before calibration — waits for Space/Next
  INSTRUCTIONS_TASK: 'instructions_task',  // explanation before game 1 — waits for Space/Next
  COUNTDOWN:    'countdown',
  PLAYING:      'playing',
  INTERMISSION: 'intermission', // between block 1 and block 2
  INSTRUCTIONS_POSTCAL: 'instructions_postcal',  // explanation before the post-calibration — waits for Space/Next
  POST_CALIBRATING: 'post_calibrating',          // post-calibration (after the last game) — records only
  DONE:         'done',
};

// Groups that follow the slow curve (the age profile's slowBpm); every other
// group ('natural', Control) breathes at the subject's natural BPM.
// 'regulation' works exactly like 'slow' (Target) — only the name differs, and
// it is recorded as such in the data.
export const SLOW_BPM_GROUPS = ['slow', 'regulation'];

// A session's output folder: one per subject and task, so the same subject
// code can run every task (and match its baseline files) without one task's
// files overwriting another's — `<DATA_DIR>/<subject>/<group>/`, e.g.
// output_data/bio_game/a003/natural/. Used by the CSV writer and by the
// experimenter's "data already exists" check.
export function sessionDir(subjectCode, group) {
  return `${CONFIG.DATA_DIR}/${subjectCode}/${group}`;
}
