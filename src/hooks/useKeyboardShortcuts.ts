import { useEffect } from 'react';

interface KeyboardShortcutsOptions {
  enabled: boolean;
  onTogglePlay: () => void;
  onSeekDelta: (deltaSeconds: number) => void;
  onToggleFullscreen: () => void;
  onToggleMute: () => void;
  onToggleChat: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    tag === 'button' ||
    tag === 'summary' ||
    tag === 'a' ||
    target.isContentEditable
  );
}

export function useKeyboardShortcuts({
  enabled,
  onTogglePlay,
  onSeekDelta,
  onToggleFullscreen,
  onToggleMute,
  onToggleChat,
}: KeyboardShortcutsOptions): void {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      switch (event.key.toLowerCase()) {
        case ' ':
        case 'k':
          event.preventDefault();
          onTogglePlay();
          break;
        case 'arrowleft':
        case 'j':
          event.preventDefault();
          onSeekDelta(-10);
          break;
        case 'arrowright':
        case 'l':
          event.preventDefault();
          onSeekDelta(10);
          break;
        case 'f':
          event.preventDefault();
          onToggleFullscreen();
          break;
        case 'm':
          event.preventDefault();
          onToggleMute();
          break;
        case 'c':
          event.preventDefault();
          onToggleChat();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    enabled,
    onSeekDelta,
    onToggleChat,
    onToggleFullscreen,
    onToggleMute,
    onTogglePlay,
  ]);
}
