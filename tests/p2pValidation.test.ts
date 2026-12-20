import { describe, expect, it, vi } from 'vitest';
import { resolveIceConfig } from '../src/lib/iceConfig';
import {
  validateChatPayload,
  validatePeerPresencePayload,
  validateReactionPayload,
  validateSourceChangePayload,
  validateStateRequestPayload,
  validateSyncPayload,
} from '../src/lib/p2pValidation';

describe('p2pValidation', () => {
  it('accepts valid SyncPayload and rejects malformed or out-of-bounds payloads', () => {
    const valid = validateSyncPayload({
      seq: 3,
      sourceRev: 1,
      hostEpoch: 2,
      hostId: 'peer-1',
      type: 'play',
      time: 42.5,
      isPlaying: true,
      playbackRate: 1,
      sentAt: Date.now(),
    });
    expect(valid).not.toBeNull();
    expect(valid?.hostEpoch).toBe(2);

    // Invalid types / NaN / negative / bad enum
    expect(validateSyncPayload(null)).toBeNull();
    expect(validateSyncPayload({ seq: -1 })).toBeNull();
    expect(
      validateSyncPayload({
        seq: 1,
        sourceRev: 1,
        hostEpoch: -1,
        hostId: 'peer-1',
        type: 'play',
        time: 10,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 1000,
      })
    ).toBeNull();
    expect(
      validateSyncPayload({
        seq: 1,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'peer-1',
        type: 'eval-injection',
        time: 10,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 1000,
      })
    ).toBeNull();
    expect(
      validateSyncPayload({
        seq: 1,
        sourceRev: 1,
        hostEpoch: 0,
        hostId: 'peer-1',
        type: 'seek',
        time: Number.NaN,
        isPlaying: true,
        playbackRate: 1,
        sentAt: 1000,
      })
    ).toBeNull();
  });

  it('rejects unsafe integer counters and inherited payload fields', () => {
    const valid = { seq: 1, sourceRev: 1, hostEpoch: 0, hostId: 'peer',
      type: 'play', time: 0, isPlaying: true, playbackRate: 1, sentAt: 1 };
    expect(validateSyncPayload({ ...valid, seq: Number.MAX_SAFE_INTEGER + 1 })).toBeNull();
    expect(validateSyncPayload(Object.create(valid))).toBeNull();
  });

  it('drops TURN entries without credentials and preserves valid entries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      iceServers: [{ urls: 'turn:example.com:3478' },
        { urls: 'turns:example.com:5349', username: 'short-lived', credential: 'token' }]
    }))));
    try {
      const result = await resolveIceConfig('https://turn.example/token');
      expect(result.hasTurn).toBe(true);
      expect(result.rtcConfig.iceServers).toHaveLength(3);
      expect(result.rtcConfig.iceServers?.[2].username).toBe('short-lived');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('validates SourceChangePayload including YouTube IDs and local-sync fingerprints', () => {
    expect(
      validateSourceChangePayload({
        source: { mode: 'youtube', sourceRev: 1, videoId: 'dQw4w9WgXcQ', title: 'Test' },
        hostId: 'host-1',
        hostEpoch: 0,
        sentAt: 1000,
      })
    ).not.toBeNull();

    // Bad YouTube ID rejected
    expect(
      validateSourceChangePayload({
        source: { mode: 'youtube', sourceRev: 1, videoId: '<script>alert(1)</script>' },
        hostId: 'host-1',
        hostEpoch: 0,
        sentAt: 1000,
      })
    ).toBeNull();
  });

  it('validates chat, reaction, presence, and state request payloads with length limits', () => {
    expect(
      validateChatPayload({
        id: 'c1',
        senderName: 'Alex',
        text: 'Hello!',
        sentAt: 1000,
      })
    ).not.toBeNull();
    expect(
      validateChatPayload({
        id: 'c2',
        senderName: 'Alex',
        text: 'a'.repeat(501),
        sentAt: 1000,
      })
    ).toBeNull();

    expect(
      validateReactionPayload({
        id: 'r1',
        emoji: '🍿',
        senderName: 'Alex',
        sentAt: 1000,
      })
    ).not.toBeNull();
    expect(
      validateReactionPayload({
        id: 'r2',
        emoji: '💀',
        senderName: 'Alex',
        sentAt: 1000,
      })
    ).toBeNull();

    expect(
      validatePeerPresencePayload({
        name: 'Sam',
        joinedAt: 1000,
        hostEpoch: 1,
        isReady: true,
        isBuffering: false,
        isMicOn: true,
        hasLocalFile: false,
        fingerprint: null,
      })
    ).not.toBeNull();

    expect(validateStateRequestPayload({ requesterId: 'p1', sentAt: 1000 })).not.toBeNull();
    expect(validateStateRequestPayload({ requesterId: '', sentAt: 1000 })).toBeNull();
  });

  it('enforces HTTPS and handles 429 rate-limit fallback in resolveIceConfig', async () => {
    const insecure = await resolveIceConfig('http://evil.example/turn');
    expect(insecure.hasTurn).toBe(false);
    expect(insecure.turnError).toContain('HTTPS');

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const rateLimited = await resolveIceConfig('https://turn.example/token');
    expect(rateLimited.hasTurn).toBe(false);
    expect(rateLimited.turnError).toContain('rate limit');
    vi.unstubAllGlobals();
  });
});
