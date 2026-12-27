import { beforeEach, describe, expect, it } from 'vitest';
import { useRoomStore } from '../src/store/useRoomStore';

describe('ready gate lifecycle', () => {
  beforeEach(() => {
    useRoomStore.getState().resetRoom();
    useRoomStore.getState().setSource({ mode: 'youtube', sourceRev: 1, videoId: 'test-video' });
  });

  it('stays dismissed after playback pauses, buffers or seeks, even without marking ready', () => {
    const state = useRoomStore.getState();
    expect(state.readyGateDismissed).toBe(false);
    state.setPlaybackState({ currentTime: 0, isPlaying: false });
    expect(useRoomStore.getState().readyGateDismissed).toBe(false);
    state.setPlaybackState({ isPlaying: true });
    state.setPlaybackState({ isPlaying: false, currentTime: 12 });
    state.setPlaybackState({ currentTime: 18 });
    expect(useRoomStore.getState().readyGateDismissed).toBe(true);
    expect(useRoomStore.getState().localReady).toBe(false);
  });

  it('opens the gate again when a new source is selected', () => {
    const state = useRoomStore.getState();
    state.setLocalReady(true);
    state.setPlaybackState({ isPlaying: true });
    state.setSource({ mode: 'youtube', sourceRev: 2, videoId: 'next-video' });
    expect(useRoomStore.getState().readyGateDismissed).toBe(false);
    expect(useRoomStore.getState().localReady).toBe(false);
  });
});
