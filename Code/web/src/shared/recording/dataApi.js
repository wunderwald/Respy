// dataApi — sends run documents to the data server, which stores
// them in MySQL (the browser can't talk to MySQL itself). Contract and table
// schema: server/README.md, server/schema.sql.
//
// Every run is first written to the on-device queue (pendingStore), then
// uploaded; it leaves the queue only once the server confirms it. So nothing
// is lost while the URL is still a placeholder, the tablet is offline, or the
// server is down — the queue is retried on page load, when the device comes
// back online, every minute, and after each run.

import { putPending, removePendingIf, updatePendingIf, listPending, countPending } from './pendingStore.js';

/**
 * Configured in .env (VITE_DATA_API_URL) — see the comment there. Default:
 * api/runs.php relative to the site root, i.e. the PHP endpoint deployed
 * with the games on the same webspace (public/api/runs.php → dist/api/runs.php).
 */
export const DATA_API_URL = import.meta.env.VITE_DATA_API_URL || 'api/runs.php';

const REQUEST_TIMEOUT_MS = 30_000;
const AUTO_FLUSH_INTERVAL_MS = 60_000;

// The site root: where the menu's index.html, the game folders (river/,
// river_tap/) and api/ live. Pages sit at different depths, so a relative
// endpoint can't be resolved against the page. The built JavaScript always
// sits in <root>/assets/, so the root is one level above this module —
// whether the site is at the domain root or in a subfolder. (Dev server:
// modules are served from /src/..., the root is simply /.)
const SITE_ROOT = import.meta.env.DEV
  ? new URL('/', window.location.href)
  : new URL('../', import.meta.url);

/** Absolute endpoint URL (relative values resolve against the site root). */
function endpointUrl() {
  return new URL(DATA_API_URL, SITE_ROOT);
}

/** False while the URL is unusable or a *.invalid placeholder. */
export function isConfigured() {
  try {
    return !endpointUrl().hostname.endsWith('.invalid');
  } catch {
    return false;
  }
}

// ── status for the UI ──────────────────────────────────────────────────────

let lastError = null;
const listeners = new Set();

/** @param {(status: {pending: number, configured: boolean, lastError: string|null}) => void} cb */
export function onUploadStatus(cb) {
  listeners.add(cb);
  getUploadStatus().then(cb);
  return () => listeners.delete(cb);
}

export async function getUploadStatus() {
  let pending = 0;
  try { pending = await countPending(); } catch { /* no IndexedDB */ }
  return { pending, configured: isConfigured(), lastError };
}

async function notify() {
  const status = await getUploadStatus();
  for (const cb of listeners) cb(status);
}

// ── upload ──────────────────────────────────────────────────────────────────

/**
 * POST one document. Done only when the endpoint confirms it in its JSON
 * reply ({"status": "stored" | "updated" | "duplicate"}), or answers 409 "already
 * stored". A bare 2xx isn't enough: a webspace that doesn't run PHP would
 * answer 200 with the script's source, and a run must never be dropped
 * from the queue on that.
 * @returns {Promise<{ok: true} | {ok: false, retryable: boolean, error: string}>}
 */
async function post(doc) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(endpointUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
      signal: ctrl.signal,
    });
    if (res.status === 409) return { ok: true };
    if (res.ok) {
      const reply = await res.json().catch(() => null);
      // stored: new row; updated: a longer/complete version replaced a
      // checkpoint; duplicate: the server already has this or a newer version
      if (['stored', 'updated', 'duplicate'].includes(reply?.status)) return { ok: true };
      return { ok: false, retryable: true, error: 'unexpected server reply (is PHP running?)' };
    }
    // 4xx other than timeout/rate-limit: this document is the problem —
    // keep it queued, but don't let it block the documents behind it.
    const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
    return { ok: false, retryable, error: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, retryable: true, error: e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network error') };
  } finally {
    clearTimeout(timer);
  }
}

let flushing = null;
let queuedWhileFlushing = false;

/**
 * Try to upload everything queued on this device. Single-flight; if
 * something new is queued meanwhile, one more pass follows right after.
 */
export function flushPending() {
  if (flushing) {
    queuedWhileFlushing = true;
    return flushing;
  }
  flushing = doFlush().finally(() => {
    flushing = null;
    notify();
    if (queuedWhileFlushing) {
      queuedWhileFlushing = false;
      flushPending();
    }
  });
  return flushing;
}

async function doFlush() {
  if (!isConfigured()) return;
  let entries;
  try { entries = await listPending(); } catch { return; }
  lastError = null;
  for (const entry of entries) {
    const result = await post(entry.doc);
    // (a newer version of the run may have been queued during the upload:
    // it stays queued and goes up next time)
    if (result.ok) {
      await removePendingIf(entry.run_id, entry.version);
      continue;
    }
    lastError = result.error;
    await updatePendingIf({ ...entry, attempts: entry.attempts + 1, last_error: result.error });
    if (result.retryable) break; // server/network down — stop, retry later
  }
}

/**
 * Queue a run document and try to upload it right away. A newer version of
 * the same run (a later checkpoint, the finished run) replaces the queued
 * one, as the queue is keyed by run_id.
 * @param {object} doc  must carry a `run_id`
 */
export async function submitRun(doc) {
  // Ask the browser not to evict our storage under pressure (best effort).
  navigator.storage?.persist?.().catch(() => {});
  try {
    await putPending({
      run_id: doc.run_id,
      version: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      queued_at: new Date().toISOString(),
      attempts: 0,
      last_error: null,
      doc,
    });
  } catch (e) {
    // No IndexedDB (rare: some private modes) — one direct attempt, no queue.
    console.error('[dataApi] could not queue run, sending once without retry:', e);
    if (isConfigured()) {
      const result = await post(doc);
      if (!result.ok) console.error('[dataApi] upload failed, run NOT stored:', result.error);
    }
    return;
  }
  notify();
  flushPending();
}

let autoFlushStarted = false;

/** Retry the queue now, whenever the device comes online, and periodically. Idempotent. */
export function startAutoFlush() {
  if (autoFlushStarted) return;
  autoFlushStarted = true;
  flushPending();
  window.addEventListener('online', () => flushPending());
  setInterval(() => flushPending(), AUTO_FLUSH_INTERVAL_MS);
}
