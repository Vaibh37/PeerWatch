import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomCredentials } from '../src/types';
import { PeerWatchClient, type P2PCallbacks } from '../src/lib/p2p';
import { joinRoom } from 'trystero';
import { resolveIceConfig } from '../src/lib/iceConfig';

vi.mock('trystero', () => ({ joinRoom: vi.fn() }));
vi.mock('../src/lib/iceConfig', () => ({ resolveIceConfig: vi.fn() }));

const credentials: RoomCredentials = { visualCode: 'K7X2', secret: 'AAAAAAAAAAAAAAAAAAAAAA', roomId: 'room', fragment: '#K7X2.AAAAAAAAAAAAAAAAAAAAAA' };

function mockRoom() {
  const pc = Object.assign(new EventTarget(), {
    connectionState: 'connected',
    iceConnectionState: 'connected',
    getStats: vi.fn().mockResolvedValue(new Map()),
  });
  const peers: Record<string, { connection: typeof pc }> = {};
  let joined: (peer: { peerId: string }) => void = () => {};
  let left: (peer: { peerId: string }) => void = () => {};
  let error: (data: { code: string }) => void = () => {};
  const room = {
    getSelf: vi.fn().mockResolvedValue({ peerId: 'self' }),
    makeAction: () => ({ onMessage: vi.fn(), send: vi.fn().mockResolvedValue(undefined) }),
    getPeers: () => peers,
    ping: vi.fn().mockResolvedValue(15),
    addStream: vi.fn().mockResolvedValue(undefined),
    leave: vi.fn().mockResolvedValue(undefined),
    onPeerJoin: (cb: typeof joined) => { joined = cb; },
    onPeerLeave: (cb: typeof left) => { left = cb; },
    onPeerStream: vi.fn(),
    onError: (cb: typeof error) => { error = cb; },
  };
  return { room, pc, join: () => { peers.partner = { connection: pc }; joined({ peerId: 'partner' }); },
    leave: () => { delete peers.partner; left({ peerId: 'partner' }); },
    error: (code: string) => error({ code }),
    state: (value: string) => { pc.connectionState = value; pc.iceConnectionState = value; pc.dispatchEvent(new Event('connectionstatechange')); },
  };
}

describe('mobile network recovery', () => {
  let callbacks: P2PCallbacks;
  let client: PeerWatchClient;
  let first: ReturnType<typeof mockRoom>;
  let second: ReturnType<typeof mockRoom>;
  const turn = { rtcConfig: { iceServers: [{ urls: 'turns:example.test:443', username: 'test', credential: 'test' }] }, hasTurn: true };

  beforeEach(async () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    first = mockRoom();
    second = mockRoom();
    vi.mocked(joinRoom).mockReset().mockReturnValueOnce(first.room as never).mockReturnValue(second.room as never);
    vi.mocked(resolveIceConfig).mockReset().mockImplementation(async (endpoint) =>
      endpoint === '' ? { rtcConfig: { iceServers: [{ urls: 'stun:example.test:3478' }] }, hasTurn: false } : turn);
    callbacks = {
      onPeerJoin: vi.fn(), onPeerLeave: vi.fn(), onSync: vi.fn(), onSourceChange: vi.fn(),
      onStateRequest: vi.fn(), onPresence: vi.fn(), onChat: vi.fn(), onReaction: vi.fn(),
      onMovieStream: vi.fn(), onVoiceStream: vi.fn(), onConnectionStatus: vi.fn(),
      onPeerRtt: vi.fn(), onStreamStats: vi.fn(),
    };
    client = new PeerWatchClient(callbacks);
    await client.connect(credentials);
  });

  afterEach(async () => {
    await client.destroy();
    vi.useRealTimers();
  });

  it('opens a normal room with direct STUN only and never requests relay while waiting', async () => {
    expect(resolveIceConfig).toHaveBeenCalledExactlyOnceWith('');
    expect(joinRoom).toHaveBeenCalledWith(expect.objectContaining({
      rtcConfig: { iceServers: [{ urls: 'stun:example.test:3478' }] },
    }), credentials.roomId);
    await vi.advanceTimersByTimeAsync(20000);
    expect(resolveIceConfig).toHaveBeenCalledTimes(1);
    first.join();
    expect(client.getHasTurn()).toBe(false);
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('connected');
  });

  it('requests relay credentials immediately for an explicit relay invite', async () => {
    await client.destroy();
    window.history.replaceState(null, '', '/?relay=1');
    vi.mocked(resolveIceConfig).mockClear();
    client = new PeerWatchClient(callbacks);
    await client.connect(credentials);
    expect(resolveIceConfig).toHaveBeenCalledExactlyOnceWith();
    expect(joinRoom).toHaveBeenLastCalledWith(expect.objectContaining({
      rtcConfig: expect.objectContaining({ iceTransportPolicy: 'relay' }),
    }), credentials.roomId);
  });

  it('keeps the peer and room on a four-second network interruption', async () => {
    first.join();
    first.state('disconnected');
    await vi.advanceTimersByTimeAsync(4000);
    expect(callbacks.onPeerLeave).not.toHaveBeenCalled();
    first.state('connected');
    await vi.advanceTimersByTimeAsync(5000);
    expect(callbacks.onPeerLeave).not.toHaveBeenCalled();
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('connected');
    expect(joinRoom).toHaveBeenCalledTimes(1);
  });

  it('rejoins the same room with TURN-only transport after an interrupted peer is lost', async () => {
    first.join();
    first.state('disconnected');
    await vi.advanceTimersByTimeAsync(4000);
    first.leave();
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onPeerLeave).toHaveBeenCalledTimes(1);
    expect(joinRoom).toHaveBeenCalledTimes(2);
    expect(joinRoom).toHaveBeenLastCalledWith(expect.objectContaining({
      password: credentials.secret, rtcConfig: expect.objectContaining({ iceTransportPolicy: 'relay' }),
    }), credentials.roomId);
  });

  it('recovers when Trystero emits leave before our hard ICE failure listener', async () => {
    first.join();
    first.pc.connectionState = 'failed';
    first.leave();
    await vi.advanceTimersByTimeAsync(1000);
    expect(joinRoom).toHaveBeenLastCalledWith(expect.objectContaining({
      rtcConfig: expect.objectContaining({ iceTransportPolicy: 'relay' }),
    }), credentials.roomId);
  });

  it('does not tear down a healthy peer when signaling reports a relay failure', async () => {
    first.join();
    first.error('relay-failed');
    await vi.advanceTimersByTimeAsync(3000);
    expect(joinRoom).toHaveBeenCalledTimes(1);
    expect(callbacks.onPeerLeave).not.toHaveBeenCalled();
  });

  it('does not force a reconnect when a partner leaves normally', async () => {
    first.join();
    first.leave();
    await vi.advanceTimersByTimeAsync(9000);
    expect(joinRoom).toHaveBeenCalledTimes(1);
    expect(callbacks.onPeerLeave).toHaveBeenCalledTimes(1);
  });

  it('retries a failed initial negotiation directly before escalating to relay', async () => {
    first.error('peer-connect-failed');
    await vi.advanceTimersByTimeAsync(1000);
    expect(resolveIceConfig).toHaveBeenCalledTimes(2);
    expect(resolveIceConfig).toHaveBeenNthCalledWith(2, '');
    second.error('peer-connect-failed');
    await vi.advanceTimersByTimeAsync(2000);
    expect(resolveIceConfig).toHaveBeenCalledTimes(3);
    expect(resolveIceConfig).toHaveBeenNthCalledWith(3);
    expect(joinRoom).toHaveBeenLastCalledWith(expect.objectContaining({
      rtcConfig: expect.objectContaining({ iceTransportPolicy: 'relay' }),
    }), credentials.roomId);
  });

  it('recovers direct signaling if automatic relay verification fails', async () => {
    first.error('peer-connect-failed');
    await vi.advanceTimersByTimeAsync(1000);
    vi.mocked(resolveIceConfig).mockResolvedValueOnce({ rtcConfig: {}, hasTurn: false, turnError: 'verification unavailable' });
    second.error('peer-connect-failed');
    await vi.advanceTimersByTimeAsync(2000);
    expect(joinRoom).toHaveBeenCalledTimes(3);
    expect(resolveIceConfig).toHaveBeenLastCalledWith('');
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('connecting', expect.stringContaining('Retrying directly'));
    second.error('peer-connect-failed');
    await vi.advanceTimersByTimeAsync(4000);
    expect(vi.mocked(resolveIceConfig).mock.calls.filter(args => args.length === 0)).toHaveLength(1);
  });

  it('retries a stalled guest once, then displays recovery guidance without verification', async () => {
    await client.destroy();
    vi.mocked(joinRoom).mockClear().mockReturnValue(second.room as never);
    vi.mocked(resolveIceConfig).mockClear();
    client = new PeerWatchClient(callbacks);
    await client.connect(credentials, true);
    await vi.advanceTimersByTimeAsync(16000);
    expect(joinRoom).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15000);
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('connecting', expect.stringContaining('Partner not reached'));
    expect(vi.mocked(resolveIceConfig).mock.calls).toEqual([[''], ['']]);
    second.join();
    await vi.advanceTimersByTimeAsync(20000);
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('connected');
    expect(joinRoom).toHaveBeenCalledTimes(2);
  });

  it('can exit explicit relay mode and retry direct after relay verification fails', async () => {
    await client.destroy();
    window.history.replaceState(null, '', '/?relay=1');
    vi.mocked(resolveIceConfig).mockResolvedValueOnce({ rtcConfig: {}, hasTurn: false, turnError: 'verification unavailable' });
    client = new PeerWatchClient(callbacks);
    await client.connect(credentials, true);
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('failed', expect.stringContaining('verification unavailable'));
    client.retryDirect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(window.location.search).toBe('');
    expect(resolveIceConfig).toHaveBeenLastCalledWith('');
    expect(joinRoom).toHaveBeenLastCalledWith(expect.objectContaining({ rtcConfig: { iceServers: [{ urls: 'stun:example.test:3478' }] } }), credentials.roomId);
  });

  it('reports relay verification failure and permits an explicit retry', async () => {
    vi.mocked(resolveIceConfig).mockResolvedValueOnce({ rtcConfig: {}, hasTurn: false, turnError: 'verification unavailable' });
    client.retryWithRelay();
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onConnectionStatus).toHaveBeenLastCalledWith('failed', expect.stringContaining('verification unavailable'));
    expect(joinRoom).toHaveBeenCalledTimes(1);
    client.retryWithRelay();
    await vi.advanceTimersByTimeAsync(1000);
    expect(joinRoom).toHaveBeenCalledTimes(2);
  });
});
