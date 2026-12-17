// runTracker — connects a game's state changes to the run export: a new
// export (run_id) when a run starts, a checkpoint of the run so far every
// CHECKPOINT_INTERVAL_S and whenever the page is hidden or left (app
// switch, back to the menu, tab closed), and the finished run at game over.
// So a run stopped early is still stored up to its last checkpoint.

import { createRunExport, CHECKPOINT_INTERVAL_S } from './runExport.js';

/**
 * @param {() => object} getGame  the game instance (with getRunData(now?))
 * @param {() => object} [getContext]  page-level extras for the document,
 *   read when a run starts (e.g. { audio, calibration })
 * @returns {{ onStateChange(state: string): void }}
 */
export function createRunTracker(getGame, getContext = () => ({})) {
  let current = null;
  let timer = null;

  const checkpoint = () => {
    if (current) current.checkpoint(getGame().getRunData(performance.now()));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') checkpoint();
  });
  window.addEventListener('pagehide', checkpoint);

  return {
    onStateChange(state) {
      if (state === 'playing') {
        current = createRunExport(getContext());
        clearInterval(timer);
        timer = setInterval(checkpoint, CHECKPOINT_INTERVAL_S * 1000);
      } else if (state === 'game_over' && current) {
        clearInterval(timer);
        current.finish(getGame().getRunData());
        current = null;
      }
    },
  };
}
