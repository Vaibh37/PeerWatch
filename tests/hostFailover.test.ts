import { describe, expect, it } from 'vitest';
import { resolveHostFailover } from '../src/lib/syncEngine';
import type { PeerProfile } from '../src/types';

function makePeer(overrides: Partial<PeerProfile> & { id: string }): PeerProfile {
  return {
    name: overrides.id,
    joinedAt: 1000,
    isHost: false,
    isReady: true,
    isBuffering: false,
    isSpeaking: false,
    isMicOn: false,
    hasLocalFile: false,
    rttMs: 20,
    fingerprint: null,
    ...overrides,
  };
}

describe('resolveHostFailover', () => {
  it('deterministically promotes the earliest-joined peer in YouTube mode', () => {
    const peers: PeerProfile[] = [
      makePeer({ id: 'host-a', joinedAt: 100, isHost: true }),
      makePeer({ id: 'peer-c', joinedAt: 300 }),
      makePeer({ id: 'peer-b', joinedAt: 200 }),
    ];

    const result = resolveHostFailover(peers, 'host-a', 'youtube');
    expect(result.nextHostId).toBe('peer-b');
    expect(result.shouldPause).toBe(false);
    expect(result.reason).toBeUndefined();
  });

  it('breaks joinedAt ties deterministically by lexicographical peer ID', () => {
    const peers: PeerProfile[] = [
      makePeer({ id: 'host-a', joinedAt: 100, isHost: true }),
      makePeer({ id: 'peer-z', joinedAt: 200 }),
      makePeer({ id: 'peer-a', joinedAt: 200 }),
    ];

    const result = resolveHostFailover(peers, 'host-a', 'local-sync');
    expect(result.nextHostId).toBe('peer-a');
    expect(result.shouldPause).toBe(false);
  });

  it('never promotes a guest without the local file in local-stream mode', () => {
    const peers: PeerProfile[] = [
      makePeer({ id: 'host-a', joinedAt: 100, isHost: true, hasLocalFile: true }),
      makePeer({ id: 'guest-b', joinedAt: 200, hasLocalFile: false }),
    ];

    const result = resolveHostFailover(peers, 'host-a', 'local-stream');
    expect(result.nextHostId).toBeNull();
    expect(result.shouldPause).toBe(true);
    expect(result.reason).toBe('Host disconnected. Waiting for reconnection or a new video.');
  });

  it('promotes a remaining peer in local-stream mode only if they possess the local file', () => {
    const peers: PeerProfile[] = [
      makePeer({ id: 'host-a', joinedAt: 100, isHost: true, hasLocalFile: true }),
      makePeer({ id: 'guest-b', joinedAt: 200, hasLocalFile: false }),
      makePeer({ id: 'guest-c', joinedAt: 300, hasLocalFile: true }),
    ];

    const result = resolveHostFailover(peers, 'host-a', 'local-stream');
    expect(result.nextHostId).toBe('guest-c');
    expect(result.shouldPause).toBe(false);
  });
});
