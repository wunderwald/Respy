// Baseline output file naming + the natural-BPM read-back used by bioGame.
//
// Kept in one place so the writer (baseline.js) and the reader (bioGame's
// natural-BPM auto-load in experimenter.js) can't drift apart.
//
// Layout (see ../sessionPaths.js): one folder per recording, the baseline
// name's slug as the sub-task —
//   <DATA_DIR>/<subject>/<start time>/<slug>/recording.csv   raw signal
//   <DATA_DIR>/<subject>/<start time>/<slug>/estimates.csv   breathing-rate estimates
// Older recordings are flat files, which the read-back still finds:
//   <DATA_DIR>/<subject>_baseline_<slug>_estimates.csv, and before baselines
//   had names <DATA_DIR>/<subject>_baseline_estimates.csv.

import { CONFIG } from './baseline_config.js';
import { sessionDir, listSessions } from '../sessionPaths.js';

// The baseline whose breathing rate is the participant's natural rate.
export const RESTING = CONFIG.NAMES.find((n) => n.slug === 'resting') ?? CONFIG.NAMES[0];

// Physiologic range for a usable estimate (breaths per minute).
const BPM_MIN = 4;
const BPM_MAX = 25;

/** A recording's folder: `<DATA_DIR>/<subject>/<stamp>/<slug>`. */
export function recordingDir(subjectCode, stamp, slug) {
  return sessionDir(CONFIG.DATA_DIR, subjectCode, stamp, slug);
}

export const RECORDING_FILE = 'recording.csv';
export const ESTIMATES_FILE = 'estimates.csv';

// Flat files of the older layouts.
function legacyEstimatesPaths(subjectCode, slug) {
  return [
    `${CONFIG.DATA_DIR}/${subjectCode}_baseline_${slug}_estimates.csv`,
    `${CONFIG.DATA_DIR}/${subjectCode}_baseline_estimates.csv`,   // before baselines had names
  ];
}

/**
 * Natural breathing rate from the subject's **latest** Resting baseline
 * that has estimates (a recording without them, e.g. one aborted at once,
 * is skipped); without one in the current layout, the older flat files.
 * Averages every method's estimate within the physiologic range.
 *
 * @param {string} subjectCode
 * @param {(path: string) => Promise<{ok: boolean, content?: string}>} readFile
 * @param {(dir: string) => Promise<{ok: boolean, entries?: {name: string, isDir: boolean}[]}>} listDir
 * @returns {Promise<
 *   | { status: 'ok', bpm: number, count: number, path: string, stamp: string|null }
 *   | { status: 'missing' }
 *   | { status: 'invalid', path: string, stamp: string|null }>}
 *   stamp = the recording's start time (folder name); null for an older flat file.
 */
export async function loadNaturalBpm(subjectCode, readFile, listDir) {
  const sessions = listDir ? await listSessions(CONFIG.DATA_DIR, subjectCode, listDir) : [];
  const candidates = [
    ...sessions
      .filter((s) => s.subtasks.includes(RESTING.slug))
      .map((s) => ({ path: `${recordingDir(subjectCode, s.stamp, RESTING.slug)}/${ESTIMATES_FILE}`, stamp: s.stamp })),
    ...legacyEstimatesPaths(subjectCode, RESTING.slug).map((path) => ({ path, stamp: null })),
  ];
  for (const { path, stamp } of candidates) {
    const result = await readFile(path);
    if (!result.ok) continue;
    const values = parseBpmValues(result.content);
    return values.length
      ? { status: 'ok', bpm: values.reduce((a, b) => a + b, 0) / values.length, count: values.length, path, stamp }
      : { status: 'invalid', path, stamp };
  }
  return { status: 'missing' };
}

// The `bpm` column, located by its header name (works for the legacy
// `method,hz,bpm` and the current `method,hz,bpm,name` layouts alike).
function parseBpmValues(content) {
  const lines = content.trim().split(/\r?\n/);
  const col   = lines[0]?.split(',').indexOf('bpm') ?? -1;
  if (col === -1) return [];
  const values = [];
  for (const line of lines.slice(1)) {
    const bpm = parseFloat(line.split(',')[col]);
    if (Number.isFinite(bpm) && bpm >= BPM_MIN && bpm <= BPM_MAX) values.push(bpm);
  }
  return values;
}
