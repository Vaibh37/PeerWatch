import { describe, expect, it, vi } from 'vitest';

const leaveMock = vi.fn().mockResolvedValue(undefined);
const removeStreamMock = vi.fn();
const addStreamMock = vi.fn().mockResolvedValue(undefined);

vi.mock('trystero', () => ({
  selfId: 'local-test-peer',
  joinRoom: vi.fn(() => ({
    getSelf: vi.fn().mockResolvedValue({ peerId: 'local-test-peer' }),
    makeAction: () => ({ send: vi.fn().mockResolvedValue(undefined), onMessage: vi.fn() }),
    ping: vi.fn().mockResolvedValue(15),
    leave: leaveMock,
    getPeers: () => ({}),
    addStream: addStreamMock,
    removeStream: removeStreamMock,
    onPeerJoin: vi.fn(),
    onPeerLeave: vi.fn(),
    onPeerStream: vi.fn(),
    onError: vi.fn(),
  })),
}));

import { createCleanupRegistry, PeerWatchClient } from '../src/lib/p2p';
import { createRoomCredentials } from '../src/lib/roomSecret';
import { useRoomStore } from '../src/store/useRoomStore';

describe('resource cleanup', () => {
  it('stops all media tracks, clears timers/intervals, revokes object URLs, and runs teardown hooks', () => {
    vi.useFakeTimers();

    const revokeSpy = vi.fn();
    const originalRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = revokeSpy;

    const timerFired = vi.fn();
    const intervalFired = vi.fn();
    const customCleanup = vi.fn();
    const videoTrackStop = vi.fn();
    const audioTrackStop = vi.fn();

    const fakeStream = {
      getTracks: () => [
        { stop: videoTrackStop } as unknown as MediaStreamTrack,
        { stop: audioTrackStop } as unknown as MediaStreamTrack,
      ],
    } as unknown as MediaStream;

    const registry = createCleanupRegistry();
    registry.addTimer(window.setTimeout(timerFired, 500));
    registry.addInterval(window.setInterval(intervalFired, 250));
    registry.addObjectUrl('blob:https://peerwatch.test/movie-1');
    registry.addStream(fakeStream);
    registry.addCleanupFn(customCleanup);

    registry.cleanupAll();

    vi.advanceTimersByTime(2000);

    expect(timerFired).not.toHaveBeenCalled();
    expect(intervalFired).not.toHaveBeenCalled();
    expect(revokeSpy).toHaveBeenCalledWith('blob:https://peerwatch.test/movie-1');
    expect(videoTrackStop).toHaveBeenCalledTimes(1);
    expect(audioTrackStop).toHaveBeenCalledTimes(1);
    expect(customCleanup).toHaveBeenCalledTimes(1);

    URL.revokeObjectURL = originalRevoke;
    vi.useRealTimers();
  });

  it('leaves the Trystero room and stops active movie/voice tracks on PeerWatchClient.destroy()', async () => {
    leaveMock.mockClear();

    const client = new PeerWatchClient({
      onPeerJoin: vi.fn(),
      onPeerLeave: vi.fn(),
      onSync: vi.fn(),
      onSourceChange: vi.fn(),
      onStateRequest: vi.fn(),
      onPresence: vi.fn(),
      onChat: vi.fn(),
      onReaction: vi.fn(),
      onMovieStream: vi.fn(),
      onVoiceStream: vi.fn(),
      onConnectionStatus: vi.fn(),
      onPeerRtt: vi.fn(),
      onStreamStats: vi.fn(),
    });

    const creds = await createRoomCredentials();
    await client.connect(creds);

    const movieStop = vi.fn();
    const voiceStop = vi.fn();
    client.publishMovieStream({
      getTracks: () => [{ stop: movieStop } as unknown as MediaStreamTrack],
    } as unknown as MediaStream);
    client.publishVoiceStream({
      getTracks: () => [{ stop: voiceStop } as unknown as MediaStreamTrack],
    } as unknown as MediaStream);

    await client.destroy();

    expect(movieStop).toHaveBeenCalledTimes(1);
    expect(voiceStop).toHaveBeenCalledTimes(1);
    expect(leaveMock).toHaveBeenCalledTimes(1);
  });

  it('clears memory-only chat, peers, and revokes localFileUrl on store resetRoom()', () => {
    const revokeSpy = vi.fn();
    const originalRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = revokeSpy;

    const store = useRoomStore.getState();
    store.setLocalFile('blob:https://peerwatch.test/4k-file', 'movie.mp4', null);
    store.addMessage({
      id: 'm1',
      senderId: 'self',
      senderName: 'Alex',
      text: 'Hello',
      sentAt: Date.now(),
    });
    store.upsertPeer('peer-1', { name: 'Sam' });

    expect(useRoomStore.getState().messages).toHaveLength(1);
    expect(Object.keys(useRoomStore.getState().peers)).toHaveLength(1);

    store.resetRoom();

    const after = useRoomStore.getState();
    expect(revokeSpy).toHaveBeenCalledWith('blob:https://peerwatch.test/4k-file');
    expect(after.localFileUrl).toBeNull();
    expect(after.messages).toHaveLength(0);
    expect(Object.keys(after.peers)).toHaveLength(0);

    URL.revokeObjectURL = originalRevoke;
  });
});
