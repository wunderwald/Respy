// TapGamePage — the page shell for tap-controlled games: no mic, no
// calibration, just a tap target. A tap while idle/game-over (re)starts the
// game; every other tap is forwarded to the game as a registerTap() call.
import { useCallback, useEffect, useRef, useState } from 'react';
import { enterFullscreen } from './fullscreen.js';
import { createRunTracker } from '../recording/runTracker.js';
import { startAutoFlush } from '../recording/dataApi.js';
import { RotatePrompt, SubjectBadge, MenuLink } from './GameOverlays.jsx';
import './gamePage.css';

export function TapGamePage({ GameClass }) {
  const containerRef = useRef(null);
  const gameRef = useRef(null);

  const [state, setState] = useState('idle');

  // Upload any runs still queued on this device (also retries periodically).
  useEffect(() => { startAutoFlush(); }, []);

  useEffect(() => {
    // Upload the run: checkpoints while it runs, the finished run at the end.
    const tracker = createRunTracker(() => game);
    const game = new GameClass({
      sceneContainer: containerRef.current,
      onStateChange: (s) => {
        setState(s);
        tracker.onStateChange(s);
      },
    });
    gameRef.current = game;
  }, [GameClass]);

  const handlePointerDown = useCallback(() => {
    if (state === 'idle' || state === 'game_over') {
      enterFullscreen();
      gameRef.current.start();
    } else {
      gameRef.current.registerTap();
    }
  }, [state]);

  return (
    <div className="game-page">
      <div className="game-canvas-mount" ref={containerRef} onPointerDown={handlePointerDown} />
      <SubjectBadge visible={state === 'idle' || state === 'game_over'} />
      <MenuLink visible={state === 'idle' || state === 'game_over'} />
      <RotatePrompt />
    </div>
  );
}

export default TapGamePage;
