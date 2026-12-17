// runExport — assembles a run's full JSON document (game data +
// session/device context) and hands it to dataApi, which queues it on the
// device and uploads it to the data server (→ MySQL).
//
// A run is uploaded more than once while it grows: a checkpoint every
// CHECKPOINT_INTERVAL_S (and when the page is hidden or left) with
// status 'partial', then the finished run with status 'complete' — all
// under the same run_id, so the server keeps one row per run and replaces
// it with each longer version. A run that's stopped early (page closed,
// back to the menu, battery, crash) is still stored up to its last
// checkpoint. Calibration attempts are stored the same way, as their own
// records (game 'micCalibration').

import { submitRun } from './dataApi.js';
import { getSubjectId } from '../subject.js';

export const SCHEMA_VERSION = 1;

function newId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// One per page load: every run played without reloading shares it.
const SESSION_ID = newId();
const runIndex = {}; // per game: the n-th run of that game in this session

/** Seconds between checkpoint uploads of a run in progress. */
export const CHECKPOINT_INTERVAL_S = 20;

export function deviceInfo() {
  const nav = navigator;
  const uaData = nav.userAgentData;
  return {
    user_agent: nav.userAgent,
    // Chromium-only structured UA; null elsewhere (Safari, Firefox)
    ua_data: uaData ? { platform: uaData.platform, mobile: uaData.mobile, brands: uaData.brands } : null,
    platform: nav.platform ?? null,
    language: nav.language ?? null,
    languages: nav.languages ? [...nav.languages] : null,
    max_touch_points: nav.maxTouchPoints ?? null,
    hardware_concurrency: nav.hardwareConcurrency ?? null,
    device_memory_gb: nav.deviceMemory ?? null, // Chromium-only
    screen: {
      width: screen.width,
      height: screen.height,
      device_pixel_ratio: window.devicePixelRatio ?? 1,
      orientation: screen.orientation?.type ?? null,
    },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    fullscreen: !!(document.fullscreenElement || document.webkitFullscreenElement),
  };
}

/**
 * Start exporting one run (or calibration attempt). Its run_id and
 * run_index are fixed now; every upload below uses them.
 * @param {object} [context] page-level extras, e.g. { audio, calibration }
 * @returns {{ runId: string, checkpoint(runData): void, finish(runData): void }}
 *   runData: from the game's getRunData() — game, variant, time, config,
 *   detection, summary, events, timeseries. checkpoint(): the run so far
 *   (status 'partial'); finish(): the finished run (status 'complete'),
 *   after which further calls are ignored.
 */
export function createRunExport(context = {}) {
  const runId = newId();
  let index = null;
  let done = false;

  function submit(runData, status) {
    if (!runData || done) return;
    if (status === 'complete') done = true;
    const { game, variant, time, config, detection, summary, events, timeseries } = runData;
    if (index == null) index = runIndex[game] = (runIndex[game] ?? 0) + 1;
    submitRun({
      schema_version: SCHEMA_VERSION,
      run_id: runId,  // the same for all uploads of this run — the server keeps the longest/complete one
      status,         // 'partial' (checkpoint, run still going or stopped early) | 'complete'
      game,
      variant,
      subject_id: getSubjectId(), // from ?subject=… in the page URL; null if missing
      session_id: SESSION_ID,
      run_index: index,
      exported_at: new Date().toISOString(),
      time,
      device: deviceInfo(),
      ...context,
      config,
      detection,
      summary,
      events,
      timeseries,
    });
  }

  return {
    runId,
    checkpoint: (runData) => submit(runData, 'partial'),
    finish: (runData) => submit(runData, 'complete'),
  };
}
