// Subject (participant) ID, passed in the page URL: <url>/river/?subject=P01.
// Stored with every run (doc.subject_id → game_runs.subject_id). The menu
// passes the parameter on to the game links, so it can be set there once.

export const SUBJECT_PARAM = 'subject';
export const SUBJECT_MAX_LENGTH = 64; // = game_runs.subject_id VARCHAR(64)

/** The subject ID from the current URL (trimmed, capped), or null if none is given. */
export function getSubjectId() {
  const raw = new URLSearchParams(window.location.search).get(SUBJECT_PARAM);
  // Drop control characters, keep everything else (umlauts, spaces, …) as typed.
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point
  const id = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, SUBJECT_MAX_LENGTH);
  return id || null;
}
