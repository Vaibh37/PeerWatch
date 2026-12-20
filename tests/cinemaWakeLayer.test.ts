import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CinemaWakeLayer } from '../src/components/CinemaWakeLayer';
import { useAutoHide } from '../src/hooks/useAutoHide';

function Harness({ playing }: { playing: boolean }) {
  const { controlsVisible, hideCursor, registerActivity } = useAutoHide({
    isPlaying: playing,
    isSuspended: false,
  });
  return createElement('div', { 'data-controls-visible': String(controlsVisible) },
    createElement(CinemaWakeLayer, { active: hideCursor, onReveal: registerActivity }));
}

describe('cinema wake layer over cross-origin media', () => {
  let container: HTMLDivElement;
  let root: Root;
  const layer = () => container.querySelector('[data-testid="cinema-wake-layer"]');
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });
  it('appears only while controls are hidden and wakes on pointer movement', () => {
    act(() => root.render(createElement(Harness, { playing: true })));
    expect(layer()).toBeNull();
    act(() => { vi.advanceTimersByTime(2500); });
    expect(layer()).not.toBeNull();
    expect(container.firstElementChild?.getAttribute('data-controls-visible')).toBe('false');
    act(() => { layer()?.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })); });
    expect(layer()).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-controls-visible')).toBe('true');
  });
  it('wakes on touch and stays out of the way while paused', () => {
    act(() => root.render(createElement(Harness, { playing: true })));
    act(() => { vi.advanceTimersByTime(2500); });
    expect(layer()).not.toBeNull();
    act(() => { layer()?.dispatchEvent(new Event('touchstart', { bubbles: true })); });
    expect(layer()).toBeNull();
    act(() => root.render(createElement(Harness, { playing: false })));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(layer()).toBeNull();
  });
});
