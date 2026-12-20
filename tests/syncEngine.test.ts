import { describe, expect, it, vi } from 'vitest';
import { SyncEngine } from '../src/lib/syncEngine';
import type { PlayerAdapter, SyncPayload } from '../src/types';

function createMockAdapter(
  kind: 'html5' | 'youtube',
  overrides?: Partial<{
    currentTime: number;
    duration: number;
    paused: boolean;
    playbackRate: number;
    availableRates: number[];
  }>
) {
  const state = {
    currentTime: overrides?.currentTime ?? 10,
    duration: overrides?.duration ?? 300,
    paused: overrides?.paused ?? false,
    playbackRate: overrides?.playbackRate ?? 1.0,
    availableRates:
      overrides?.availableRates ??
      (kind === 'html5' ? [0.5, 0.95, 1, 1.05, 1.5] : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]),
  };

  const seekSpy = vi.fn((t: number) => {
    state.currentTime = t;
  });
  const rateSpy = vi.fn((r: number) => {
    state.playbackRate = r;
  });
  const playSpy = vi.fn(() => {
    state.paused = false;
  });
  const pauseSpy = vi.fn(() => {
    state.paused = true;
  });

  const adapter: PlayerAdapter = {
    kind,
    getCurrentTime: () => state.currentTime,
    getDuration: () => state.duration,
    isPaused: () => state.paused,
    getPlaybackRate: () => state.playbackRate,
    getAvailablePlaybackRates: () => state.availableRates,
    play: playSpy,
    pause: pauseSpy,
    seekTo: seekSpy,
    setPlaybackRate: rateSpy,
  };

  return { adapter, state, seekSpy, rateSpy, playSpy, pauseSpy };
}

describe('SyncEngine', () => {
  it('rejects duplicate or stale sequence numbers, stale sourceRevs, and stale hostEpochs', async () => {
    const engine = new SyncEngine();
    engine.resetForSource(2, 1);
    const { adapter } = createMockAdapter('html5', { currentTime: 10, paused: false });

    const basePayload: SyncPayload = {
      seq: 5,
      sourceRev: 2,
      hostEpoch: 1,
      hostId: 'host-1',
      type: 'heartbeat',
      time: 10.05,
      isPlaying: true,
      playbackRate: 1,
      sentAt: 1000,
    };

    const first = await engine.applyIncomingPayload(basePayload, adapter, 0, 1000);
    expect(first.applied).toBe(true);

    // Duplicate seq rejected
    const dup = await engine.applyIncomingPayload(basePayload, adapter, 0, 1100);
    expect(dup.applied).toBe(false);
    expect(dup.reason).toBe('stale-or-duplicate-seq');

    // Stale sourceRev rejected
    const staleRev = await engine.applyIncomingPayload(
      { ...basePayload, seq: 99, sourceRev: 1 },
      adapter,
      0,
      1200
    );
    expect(staleRev.applied).toBe(false);
    expect(staleRev.reason).toBe('stale-source-rev');

    // Stale hostEpoch rejected (old host reconnecting after failover)
    const staleEpoch = await engine.applyIncomingPayload(
      { ...basePayload, seq: 100, hostEpoch: 0, hostId: 'old-host' },
      adapter,
      0,
      1250
    );
    expect(staleEpoch.applied).toBe(false);
    expect(staleEpoch.reason).toBe('stale-host-epoch');

    // Higher hostEpoch accepted even with reset seq = 1
    const higherEpoch = await engine.applyIncomingPayload(
      { ...basePayload, seq: 1, hostEpoch: 2, hostId: 'host-2', time: 14 },
      adapter,
      0,
      1280
    );
    expect(higherEpoch.applied).toBe(true);
    expect(engine.getHostEpoch()).toBe(2);

    // State responses must also reject replayed sequence numbers
    const stateResp = await engine.applyIncomingPayload(
      { ...basePayload, seq: 1, hostEpoch: 2, type: 'state-response', time: 15 },
      adapter,
      0,
      1300
    );
    expect(stateResp.applied).toBe(false);
    expect(stateResp.reason).toBe('stale-or-duplicate-seq');
  });

  it('applies HTML5 continuous drift bands: <0.15s synced, 0.15..0.8s nudge, >0.8s hard seek', async () => {
    const engine = new SyncEngine();
    engine.resetForSource(1);

    const m1 = createMockAdapter('html5', { currentTime: 20, paused: false, playbackRate: 1.05 });
    const r1 = await engine.applyIncomingPayload(
      {
        seq: 1,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 20.08,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 1000,
      },
      m1.adapter,
      0,
      1000
    );
    expect(r1.status).toBe('synced');
    expect(r1.playbackRate).toBe(1.0);
    expect(m1.rateSpy).toHaveBeenCalledWith(1.0);
    expect(m1.seekSpy).not.toHaveBeenCalled();

    const m2 = createMockAdapter('html5', { currentTime: 20, paused: false });
    const r2 = await engine.applyIncomingPayload(
      {
        seq: 2,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 20.4,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 2000,
      },
      m2.adapter,
      0,
      2000
    );
    expect(r2.action).toBe('nudge');
    expect(r2.playbackRate).toBe(1.05);
    expect(m2.rateSpy).toHaveBeenCalledWith(1.05);

    const m3 = createMockAdapter('html5', { currentTime: 20.4, paused: false });
    const r3 = await engine.applyIncomingPayload(
      {
        seq: 3,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 20.0,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 3000,
      },
      m3.adapter,
      0,
      3000
    );
    expect(r3.action).toBe('nudge');
    expect(r3.playbackRate).toBe(0.95);
    expect(m3.rateSpy).toHaveBeenCalledWith(0.95);

    const m4 = createMockAdapter('html5', { currentTime: 20, paused: false });
    const r4 = await engine.applyIncomingPayload(
      {
        seq: 4,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 23.0,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 4000,
      },
      m4.adapter,
      0,
      4000
    );
    expect(r4.action).toBe('seek');
    expect(m4.seekSpy).toHaveBeenCalledWith(23.0);
    expect(m4.rateSpy).toHaveBeenCalledWith(1.0);
  });

  it('uses discrete-rate drift logic on YouTube without assuming 0.95x/1.05x exist', async () => {
    const engine = new SyncEngine();
    engine.resetForSource(1);

    const yt = createMockAdapter('youtube', {
      currentTime: 50,
      paused: false,
      availableRates: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2],
    });

    const r1 = await engine.applyIncomingPayload(
      {
        seq: 1,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 50.28,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 5000,
      },
      yt.adapter,
      0,
      5000
    );
    expect(r1.status).toBe('synced');
    expect(r1.action).toBe('none');
    expect(yt.seekSpy).not.toHaveBeenCalled();
    expect(yt.rateSpy).not.toHaveBeenCalledWith(1.05);

    const r2 = await engine.applyIncomingPayload(
      {
        seq: 2,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 50.6,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 6000,
      },
      yt.adapter,
      0,
      6000
    );
    expect(r2.action).toBe('seek');
    expect(yt.seekSpy).toHaveBeenCalledWith(50.6);

    yt.state.currentTime = 50.0;
    yt.seekSpy.mockClear();
    const r3 = await engine.applyIncomingPayload(
      {
        seq: 3,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'heartbeat',
        time: 50.8,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 6500,
      },
      yt.adapter,
      0,
      6500
    );
    expect(r3.action).toBe('none');
    expect(yt.seekSpy).not.toHaveBeenCalled();
  });

  it('prevents feedback loops by suppressing player events triggered by remote or local commands', async () => {
    const engine = new SyncEngine();
    engine.resetForSource(1);
    const { adapter } = createMockAdapter('html5', { currentTime: 10, paused: true });

    await engine.applyIncomingPayload(
      {
        seq: 1,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'host-1',
        type: 'play',
        time: 10,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 1000,
      },
      adapter,
      0,
      1000
    );

    expect(engine.shouldSuppressPlayerEvent('play', 10.08, 1080)).toBe(true);
    expect(engine.shouldSuppressPlayerEvent('pause', 12.0, 3000)).toBe(false);
  });
});
