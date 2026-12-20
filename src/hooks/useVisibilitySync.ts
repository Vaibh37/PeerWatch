import { useEffect } from 'react';

interface UseVisibilitySyncOptions {
  enabled: boolean;
  onRequestResync: (reason: 'visibility' | 'online') => void;
}

export function useVisibilitySync({
  enabled,
  onRequestResync,
}: UseVisibilitySyncOptions): void {
  useEffect(() => {
    if (!enabled) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        onRequestResync('visibility');
      }
    };

    const handleOnline = () => {
      onRequestResync('online');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [enabled, onRequestResync]);
}
