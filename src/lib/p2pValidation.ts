import type {
  ChatPayload,
  FileFingerprint,
  MediaSource,
  PeerPresencePayload,
  ReactionEmoji,
  ReactionPayload,
  SourceChangePayload,
  StateRequestPayload,
  SyncEventType,
  SyncPayload,
} from '../types';

const VALID_SYNC_TYPES = new Set<SyncEventType>([
  'play',
  'pause',
  'seek',
  'buffering',
  'heartbeat',
  'state-response',
]);

const VALID_REACTIONS = new Set<ReactionEmoji>(['❤️', '🔥', '🍿', '👏']);
const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

const MAX_TIME_SECONDS = 86400 * 7; // 7 days
const MAX_CHAT_LENGTH = 500;
const MAX_NAME_LENGTH = 48;
const MAX_TITLE_LENGTH = 256;
const MAX_ID_LENGTH = 128;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function isNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLen;
}

function validateFileFingerprint(raw: unknown): FileFingerprint | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.fileName, MAX_TITLE_LENGTH)) return null;
  if (!isFiniteNonNegative(raw.fileSize)) return null;
  if (!isFiniteNonNegative(raw.duration) || raw.duration > MAX_TIME_SECONDS) return null;
  if (typeof raw.partialHash !== 'string' || !SHA256_HEX_REGEX.test(raw.partialHash)) {
    return null;
  }
  if (typeof raw.isMkv !== 'boolean') return null;

  return {
    fileName: raw.fileName,
    fileSize: raw.fileSize,
    duration: raw.duration,
    partialHash: raw.partialHash,
    isMkv: raw.isMkv,
  };
}

function validateMediaSource(raw: unknown): MediaSource | null {
  if (!isRecord(raw)) return null;
  if (!isNonNegativeInt(raw.sourceRev)) return null;

  switch (raw.mode) {
    case 'none': {
      if (raw.title !== undefined && typeof raw.title !== 'string') return null;
      return {
        mode: 'none',
        sourceRev: raw.sourceRev,
        title: typeof raw.title === 'string' ? raw.title.slice(0, MAX_TITLE_LENGTH) : undefined,
      };
    }
    case 'youtube': {
      if (typeof raw.videoId !== 'string' || !YOUTUBE_ID_REGEX.test(raw.videoId)) {
        return null;
      }
      if (raw.title !== undefined && typeof raw.title !== 'string') return null;
      return {
        mode: 'youtube',
        sourceRev: raw.sourceRev,
        videoId: raw.videoId,
        title: typeof raw.title === 'string' ? raw.title.slice(0, MAX_TITLE_LENGTH) : undefined,
      };
    }
    case 'local-stream': {
      if (!isNonEmptyString(raw.title, MAX_TITLE_LENGTH)) return null;
      if (
        raw.duration !== undefined &&
        (!isFiniteNonNegative(raw.duration) || raw.duration > MAX_TIME_SECONDS)
      ) {
        return null;
      }
      return {
        mode: 'local-stream',
        sourceRev: raw.sourceRev,
        title: raw.title,
        duration: raw.duration as number | undefined,
      };
    }
    case 'local-sync': {
      if (!isNonEmptyString(raw.title, MAX_TITLE_LENGTH)) return null;
      let fingerprint: FileFingerprint | undefined;
      if (raw.fingerprint !== undefined) {
        const parsed = validateFileFingerprint(raw.fingerprint);
        if (!parsed) return null;
        fingerprint = parsed;
      }
      return {
        mode: 'local-sync',
        sourceRev: raw.sourceRev,
        title: raw.title,
        fingerprint,
      };
    }
    default:
      return null;
  }
}

export function validateSyncPayload(raw: unknown): SyncPayload | null {
  if (!isRecord(raw)) return null;
  if (!isNonNegativeInt(raw.seq)) return null;
  if (!isNonNegativeInt(raw.sourceRev)) return null;
  if (!isNonNegativeInt(raw.hostEpoch)) return null;
  if (!isNonEmptyString(raw.hostId, MAX_ID_LENGTH)) return null;
  if (typeof raw.type !== 'string' || !VALID_SYNC_TYPES.has(raw.type as SyncEventType)) {
    return null;
  }
  if (!isFiniteNonNegative(raw.time) || raw.time > MAX_TIME_SECONDS) return null;
  if (typeof raw.isPlaying !== 'boolean') return null;
  if (
    typeof raw.playbackRate !== 'number' ||
    !Number.isFinite(raw.playbackRate) ||
    raw.playbackRate < 0.25 ||
    raw.playbackRate > 4.0
  ) {
    return null;
  }
  if (!isFiniteNonNegative(raw.sentAt)) return null;

  return {
    seq: raw.seq,
    sourceRev: raw.sourceRev,
    hostEpoch: raw.hostEpoch,
    hostId: raw.hostId,
    type: raw.type as SyncEventType,
    time: raw.time,
    isPlaying: raw.isPlaying,
    playbackRate: raw.playbackRate,
    sentAt: raw.sentAt,
  };
}

export function validateSourceChangePayload(raw: unknown): SourceChangePayload | null {
  if (!isRecord(raw)) return null;
  const source = validateMediaSource(raw.source);
  if (!source) return null;
  if (!isNonEmptyString(raw.hostId, MAX_ID_LENGTH)) return null;
  if (!isNonNegativeInt(raw.hostEpoch)) return null;
  if (!isFiniteNonNegative(raw.sentAt)) return null;

  return {
    source,
    hostId: raw.hostId,
    hostEpoch: raw.hostEpoch,
    sentAt: raw.sentAt,
  };
}

export function validateStateRequestPayload(raw: unknown): StateRequestPayload | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.requesterId, MAX_ID_LENGTH)) return null;
  if (!isFiniteNonNegative(raw.sentAt)) return null;

  return {
    requesterId: raw.requesterId,
    sentAt: raw.sentAt,
  };
}

export function validatePeerPresencePayload(raw: unknown): PeerPresencePayload | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.name, MAX_NAME_LENGTH)) return null;
  if (!isFiniteNonNegative(raw.joinedAt)) return null;
  if (!isNonNegativeInt(raw.hostEpoch)) return null;
  if (typeof raw.isReady !== 'boolean') return null;
  if (typeof raw.isBuffering !== 'boolean') return null;
  if (typeof raw.isMicOn !== 'boolean') return null;
  if (typeof raw.hasLocalFile !== 'boolean') return null;

  let fingerprint: FileFingerprint | null = null;
  if (raw.fingerprint !== null && raw.fingerprint !== undefined) {
    const parsed = validateFileFingerprint(raw.fingerprint);
    if (!parsed) return null;
    fingerprint = parsed;
  }

  return {
    name: raw.name.trim() || 'Guest',
    joinedAt: raw.joinedAt,
    hostEpoch: raw.hostEpoch,
    isReady: raw.isReady,
    isBuffering: raw.isBuffering,
    isMicOn: raw.isMicOn,
    hasLocalFile: raw.hasLocalFile,
    fingerprint,
  };
}

export function validateChatPayload(raw: unknown): ChatPayload | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.id, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyString(raw.senderName, MAX_NAME_LENGTH)) return null;
  if (!isNonEmptyString(raw.text, MAX_CHAT_LENGTH)) return null;
  if (!isFiniteNonNegative(raw.sentAt)) return null;

  const trimmed = raw.text.trim();
  if (!trimmed) return null;

  return {
    id: raw.id,
    senderName: raw.senderName.trim() || 'Guest',
    text: trimmed,
    sentAt: raw.sentAt,
  };
}

export function validateReactionPayload(raw: unknown): ReactionPayload | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.id, MAX_ID_LENGTH)) return null;
  if (typeof raw.emoji !== 'string' || !VALID_REACTIONS.has(raw.emoji as ReactionEmoji)) {
    return null;
  }
  if (!isNonEmptyString(raw.senderName, MAX_NAME_LENGTH)) return null;
  if (!isFiniteNonNegative(raw.sentAt)) return null;

  return {
    id: raw.id,
    emoji: raw.emoji as ReactionEmoji,
    senderName: raw.senderName.trim() || 'Guest',
    sentAt: raw.sentAt,
  };
}
