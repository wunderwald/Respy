// Session output folders (all tasks):
//
//   <DATA_DIR>/<subject>/<start time>/[<sub-task>/]<files>
//   e.g. output_data/bio_game/sub0/2026-12-18_14-30-05/slow/eventData.csv
//
// Every session gets its own folder, named after its start time (local time,
// sortable, safe in file names), so a subject code can be reused for any
// number of sessions and nothing is ever overwritten. Tasks with sub-tasks
// (bioGame group, baseline name, iBreath / iBeat) add one more level.

export const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

/** Folder name for a session started at `date`: `2026-12-18_14-30-05`. */
export function sessionStamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}` +
    `_${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}

/** `<dataDir>/<subject>/<stamp>[/<subtask>]` */
export function sessionDir(dataDir, subject, stamp, subtask) {
  return subtask ? `${dataDir}/${subject}/${stamp}/${subtask}` : `${dataDir}/${subject}/${stamp}`;
}

/** `2026-12-18_14-30-05` → `18.12.2026 14:30` */
export function stampLabel(stamp) {
  const m = STAMP_RE.test(stamp) && stamp.match(/^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : stamp;
}

/**
 * A subject's sessions in this layout, newest first: [{ stamp, subtasks }]
 * (subtasks = the session folder's sub-folders). Data in older layouts is
 * not listed.
 * @param {(dir: string) => Promise<{ok: boolean, entries?: {name: string, isDir: boolean}[]}>} listDir
 */
export async function listSessions(dataDir, subject, listDir) {
  const res = await listDir(`${dataDir}/${subject}`).catch(() => null);
  if (!res?.ok) return [];
  const stamps = res.entries
    .filter((e) => e.isDir && STAMP_RE.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  return Promise.all(stamps.map(async (stamp) => {
    const sub = await listDir(`${dataDir}/${subject}/${stamp}`).catch(() => null);
    return { stamp, subtasks: sub?.ok ? sub.entries.filter((e) => e.isDir).map((e) => e.name) : [] };
  }));
}

/**
 * The experimenter's hint about a subject's earlier sessions (for
 * attachSubjectCheck), or null if there are none. Start always makes a new
 * session folder, so this only informs — an amber warning when the same task
 * (and sub-task) was already run for this code, which is usually a rerun or
 * a mistyped code; plain info when only other sub-tasks were.
 * @param {string|undefined} subtask  the selected sub-task; undefined for tasks without sub-tasks
 */
export async function describeSessions(dataDir, subject, subtask, listDir) {
  const sessions = await listSessions(dataDir, subject, listDir);
  if (sessions.length === 0) return null;
  const n = sessions.length;
  const count = `${n} earlier session${n === 1 ? '' : 's'}`;
  const same = subtask === undefined ? sessions[0] : sessions.find((s) => s.subtasks.includes(subtask));
  if (same) {
    const what = subtask === undefined ? 'a session' : `a "${subtask}" session`;
    return {
      text: `⚠ ${subject} already has ${what} (${stampLabel(same.stamp)}) — Start adds a new one`,
      kind: 'warning',
    };
  }
  const last = sessions[0];
  const subs = last.subtasks.length ? ` (${last.subtasks.join(', ')})` : '';
  return { text: `${subject}: ${count}, last ${stampLabel(last.stamp)}${subs}`, kind: 'info' };
}
