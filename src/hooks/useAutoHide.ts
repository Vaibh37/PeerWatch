import { useCallback, useEffect, useRef, useState } from 'react';

const INACTIVITY_TIMEOUT_MS = 2500;

interface UseAutoHideOptions {
  isPlaying: boolean;
  isSuspended: boolean;
}

export function useAutoHide({ isPlaying, isSuspended }: UseAutoHideOptions) {
  const [controlsVisible, setControlsVisible] = useState(true);
  const timerRef = useRef<number | null>(null);

  const clearHideTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (!isPlaying || isSuspended) {
      setControlsVisible(true);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, INACTIVITY_TIMEOUT_MS);
  }, [clearHideTimer, isPlaying, isSuspended]);

  const registerActivity = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => {
    if (!isPlaying || isSuspended) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    scheduleHide();
    return clearHideTimer;
  }, [clearHideTimer, isPlaying, isSuspended, scheduleHide]);

  useEffect(() => {
    const onActivity = () => registerActivity();
    window.addEventListener('mousemove', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);

    return () => {
      clearHideTimer();
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [clearHideTimer, registerActivity]);

  return {
    controlsVisible,
    hideCursor: isPlaying && !isSuspended && !controlsVisible,
    registerActivity,
  };
}
