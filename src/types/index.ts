export type VideoMode = 'none' | 'youtube' | 'local-stream' | 'local-sync';

export type SyncStatus = 'idle' | 'synced' | 'syncing' | 'buffering' | 'error';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

export type ReactionEmoji = '❤️' | '🔥' | '🍿' | '👏';

export interface FileFingerprint {
  fileName: string;
  fileSize: number;
  duration: number;
  partialHash: string;
  isMkv: boolean;
}

export type MediaSource =
  | {
      mode: 'none';
      sourceRev: number;
      title?: string;
    }
  | {
      mode: 'youtube';
      sourceRev: number;
      videoId: string;
      title?: string;
    }
  | {
      mode: 'local-stream';
      sourceRev: number;
      title: string;
      duration?: number;
    }
  | {
      mode: 'local-sync';
      sourceRev: number;
      title: string;
      fingerprint?: FileFingerprint;
    };

export type SyncEventType =
  | 'play'
  | 'pause'
  | 'seek'
  | 'buffering'
  | 'heartbeat'
  | 'state-response';

export interface SyncPayload {
  seq: number;
  sourceRev: number;
  hostEpoch: number;
  hostId: string;
  type: SyncEventType;
  time: number;
  isPlaying: boolean;
  playbackRate: number;
  sentAt: number;
}

export interface SourceChangePayload {
  source: MediaSource;
  hostId: string;
  hostEpoch: number;
  sentAt: number;
}

export interface StateRequestPayload {
  requesterId: string;
  sentAt: number;
}

export interface PeerPresencePayload {
  name: string;
  joinedAt: number;
  hostEpoch: number;
  isReady: boolean;
  isBuffering: boolean;
  isMicOn: boolean;
  hasLocalFile: boolean;
  fingerprint: FileFingerprint | null;
}

export interface ChatPayload {
  id: string;
  senderName: string;
  text: string;
  sentAt: number;
}

export interface ReactionPayload {
  id: string;
  emoji: ReactionEmoji;
  senderName: string;
  sentAt: number;
}

export interface PeerProfile {
  id: string;
  name: string;
  joinedAt: number;
  isHost: boolean;
  isReady: boolean;
  isBuffering: boolean;
  isSpeaking: boolean;
  isMicOn: boolean;
  hasLocalFile: boolean;
  rttMs: number | null;
  fingerprint: FileFingerprint | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt: number;
  system?: boolean;
}

export interface FloatingReaction {
  id: string;
  emoji: ReactionEmoji;
  senderId: string;
  senderName: string;
  xPercent: number;
  createdAt: number;
}

export interface ToastMessage {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
  createdAt: number;
}

export interface StreamStats {
  icePath: 'direct' | 'relay' | null;
  rttMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  droppedFrames: number | null;
  bitrateKbps: number | null;
  degraded: boolean;
}

export interface RoomCredentials {
  visualCode: string;
  secret: string;
  roomId: string;
  fragment: string;
}

export interface PlayerAdapter {
  kind: 'html5' | 'youtube';
  getCurrentTime(): number;
  getDuration(): number;
  isPaused(): boolean;
  getPlaybackRate(): number;
  getAvailablePlaybackRates(): number[];
  play(): Promise<void> | void;
  pause(): void;
  seekTo(time: number): void;
  setPlaybackRate(rate: number): void;
}
