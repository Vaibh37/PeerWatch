import { create } from 'zustand';
import type {
  ChatMessage,
  ConnectionStatus,
  FileFingerprint,
  FloatingReaction,
  MediaSource,
  PeerProfile,
  ReactionEmoji,
  RoomCredentials,
  StreamStats,
  SyncStatus,
  ToastMessage,
} from '../types';

const DEFAULT_STREAM_STATS: StreamStats = {
  icePath: null,
  rttMs: null,
  packetLossPct: null,
  jitterMs: null,
  droppedFrames: null,
  bitrateKbps: null,
  degraded: false,
};

const DEFAULT_SOURCE: MediaSource = {
  mode: 'none',
  sourceRev: 0,
};

interface RoomState {
  credentials: RoomCredentials | null;
  localPeerId: string;
  localName: string;
  localJoinedAt: number;
  hostId: string | null;
  hostEpoch: number;

  connectionStatus: ConnectionStatus;
  connectionDetail: string | null;
  syncStatus: SyncStatus;
  driftSeconds: number;
  streamStats: StreamStats;

  source: MediaSource;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  movieVolume: number;
  movieMuted: boolean;
  voiceVolume: number;
  autoplayBlocked: boolean;
  hostDisconnectedNotice: string | null;
  fingerprintWarning: string | null;

  localFileUrl: string | null;
  localFileName: string | null;
  localFingerprint: FileFingerprint | null;
  hasLocalFile: boolean;

  localReady: boolean;
  localBuffering: boolean;
  autoPauseOnPartnerBuffer: boolean;
  readyGateDismissed: boolean;

  localMicOn: boolean;
  localSpeaking: boolean;

  peers: Record<string, PeerProfile>;
  messages: ChatMessage[];
  reactions: FloatingReaction[];
  toasts: ToastMessage[];

  chatOpen: boolean;
  unreadChatCount: number;
  sourceModalOpen: boolean;
  isFullscreen: boolean;

  enterRoom: (credentials: RoomCredentials, localPeerId: string, localName: string) => void;
  setLocalName: (name: string) => void;
  setHostId: (hostId: string | null) => void;
  setHostEpoch: (epoch: number) => void;
  setConnectionStatus: (status: ConnectionStatus, detail?: string | null) => void;
  setSyncTelemetry: (status: SyncStatus, driftSeconds?: number) => void;
  setStreamStats: (stats: StreamStats) => void;
  setSource: (source: MediaSource) => void;
  setPlaybackState: (
    patch: Partial<Pick<RoomState, 'isPlaying' | 'currentTime' | 'duration'>>
  ) => void;
  setMovieVolume: (volume: number) => void;
  setMovieMuted: (muted: boolean) => void;
  setVoiceVolume: (volume: number) => void;
  setAutoplayBlocked: (blocked: boolean) => void;
  setHostDisconnectedNotice: (notice: string | null) => void;
  setFingerprintWarning: (warning: string | null) => void;
  setLocalFile: (
    url: string | null,
    name: string | null,
    fingerprint: FileFingerprint | null
  ) => void;
  setLocalReady: (ready: boolean) => void;
  setLocalBuffering: (buffering: boolean) => void;
  setAutoPauseOnPartnerBuffer: (enabled: boolean) => void;
  setReadyGateDismissed: (dismissed: boolean) => void;
  setLocalMicOn: (on: boolean) => void;
  setLocalSpeaking: (speaking: boolean) => void;

  upsertPeer: (peerId: string, patch: Partial<PeerProfile>) => void;
  removePeer: (peerId: string) => void;
  setPeerSpeaking: (peerId: string, speaking: boolean) => void;
  setPeerRtt: (peerId: string, rttMs: number) => void;

  addMessage: (msg: ChatMessage) => void;
  addReaction: (
    emoji: ReactionEmoji,
    senderId: string,
    senderName: string,
    id?: string
  ) => void;
  removeReaction: (id: string) => void;
  pushToast: (level: ToastMessage['level'], title: string, detail?: string) => string;
  dismissToast: (id: string) => void;

  setChatOpen: (open: boolean) => void;
  setSourceModalOpen: (open: boolean) => void;
  setIsFullscreen: (fs: boolean) => void;
  resetRoom: () => void;
}

const initialState = {
  credentials: null as RoomCredentials | null,
  localPeerId: '',
  localName: 'You',
  localJoinedAt: 0,
  hostId: null as string | null,
  hostEpoch: 0,

  connectionStatus: 'disconnected' as ConnectionStatus,
  connectionDetail: null as string | null,
  syncStatus: 'idle' as SyncStatus,
  driftSeconds: 0,
  streamStats: DEFAULT_STREAM_STATS,

  source: DEFAULT_SOURCE,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  movieVolume: 0.85,
  movieMuted: false,
  voiceVolume: 0.9,
  autoplayBlocked: false,
  hostDisconnectedNotice: null as string | null,
  fingerprintWarning: null as string | null,

  localFileUrl: null as string | null,
  localFileName: null as string | null,
  localFingerprint: null as FileFingerprint | null,
  hasLocalFile: false,

  localReady: false,
  localBuffering: false,
  autoPauseOnPartnerBuffer: true,
  readyGateDismissed: false,

  localMicOn: false,
  localSpeaking: false,

  peers: {} as Record<string, PeerProfile>,
  messages: [] as ChatMessage[],
  reactions: [] as FloatingReaction[],
  toasts: [] as ToastMessage[],

  chatOpen: false,
  unreadChatCount: 0,
  sourceModalOpen: false,
  isFullscreen: false,
};

export const useRoomStore = create<RoomState>((set) => ({
  ...initialState,

  enterRoom: (credentials, localPeerId, localName) =>
    set({
      ...initialState,
      credentials,
      localPeerId,
      localName: localName.trim() || 'Guest',
      localJoinedAt: Date.now(),
      hostId: localPeerId,
      hostEpoch: 0,
      connectionStatus: 'connecting',
    }),

  setLocalName: (name) => set({ localName: name.trim() || 'Guest' }),

  setHostId: (hostId) =>
    set((state) => {
      const updatedPeers: Record<string, PeerProfile> = {};
      for (const [id, peer] of Object.entries(state.peers)) {
        updatedPeers[id] = { ...peer, isHost: id === hostId };
      }
      return { hostId, peers: updatedPeers };
    }),

  setHostEpoch: (hostEpoch) =>
    set((state) => ({ hostEpoch: Math.max(state.hostEpoch, hostEpoch) })),

  setConnectionStatus: (connectionStatus, detail = null) =>
    set({ connectionStatus, connectionDetail: detail }),

  setSyncTelemetry: (syncStatus, driftSeconds) =>
    set((state) => ({
      syncStatus,
      driftSeconds: driftSeconds !== undefined ? driftSeconds : state.driftSeconds,
    })),

  setStreamStats: (streamStats) => set({ streamStats }),

  setSource: (source) =>
    set({
      source,
      isPlaying: false,
      currentTime: 0,
      duration: source.mode === 'local-stream' ? source.duration ?? 0 : 0,
      localReady: false,
      localBuffering: false,
      autoplayBlocked: false,
      readyGateDismissed: false,
      hostDisconnectedNotice: null,
      fingerprintWarning: null,
      syncStatus: source.mode === 'none' ? 'idle' : 'syncing',
    }),

  // The ready gate is a one-time prompt for each source, not a paused-state overlay.
  setPlaybackState: (patch) =>
    set((state) => ({
      ...patch,
      readyGateDismissed: state.readyGateDismissed || patch.isPlaying === true,
    })),

  setMovieVolume: (movieVolume) =>
    set({ movieVolume: Math.max(0, Math.min(1, movieVolume)) }),

  setMovieMuted: (movieMuted) => set({ movieMuted }),

  setVoiceVolume: (voiceVolume) =>
    set({ voiceVolume: Math.max(0, Math.min(1, voiceVolume)) }),

  setAutoplayBlocked: (autoplayBlocked) => set({ autoplayBlocked }),

  setHostDisconnectedNotice: (hostDisconnectedNotice) => set({ hostDisconnectedNotice }),

  setFingerprintWarning: (fingerprintWarning) => set({ fingerprintWarning }),

  setLocalFile: (url, name, fingerprint) =>
    set((state) => {
      if (state.localFileUrl && state.localFileUrl !== url) {
        try {
          URL.revokeObjectURL(state.localFileUrl);
        } catch {
          // Ignore already revoked URLs
        }
      }
      return {
        localFileUrl: url,
        localFileName: name,
        localFingerprint: fingerprint,
        hasLocalFile: Boolean(url),
      };
    }),

  setLocalReady: (localReady) => set({ localReady }),

  setLocalBuffering: (localBuffering) => set({ localBuffering }),

  setAutoPauseOnPartnerBuffer: (autoPauseOnPartnerBuffer) =>
    set({ autoPauseOnPartnerBuffer }),

  setReadyGateDismissed: (readyGateDismissed) => set({ readyGateDismissed }),

  setLocalMicOn: (localMicOn) => set({ localMicOn }),

  setLocalSpeaking: (localSpeaking) => set({ localSpeaking }),

  upsertPeer: (peerId, patch) =>
    set((state) => {
      const existing = state.peers[peerId];
      const next: PeerProfile = {
        id: peerId,
        name: existing?.name ?? `Peer ${peerId.slice(0, 4)}`,
        joinedAt: existing?.joinedAt ?? Date.now(),
        isHost: state.hostId === peerId,
        isReady: existing?.isReady ?? false,
        isBuffering: existing?.isBuffering ?? false,
        isSpeaking: existing?.isSpeaking ?? false,
        isMicOn: existing?.isMicOn ?? false,
        hasLocalFile: existing?.hasLocalFile ?? false,
        rttMs: existing?.rttMs ?? null,
        fingerprint: existing?.fingerprint ?? null,
        ...patch,
      };
      return { peers: { ...state.peers, [peerId]: next } };
    }),

  removePeer: (peerId) =>
    set((state) => {
      if (!state.peers[peerId]) return state;
      const next = { ...state.peers };
      delete next[peerId];
      return { peers: next };
    }),

  setPeerSpeaking: (peerId, speaking) =>
    set((state) => {
      const peer = state.peers[peerId];
      if (!peer || peer.isSpeaking === speaking) return state;
      return {
        peers: { ...state.peers, [peerId]: { ...peer, isSpeaking: speaking } },
      };
    }),

  setPeerRtt: (peerId, rttMs) =>
    set((state) => {
      const peer = state.peers[peerId];
      if (!peer) return state;
      return {
        peers: { ...state.peers, [peerId]: { ...peer, rttMs } },
      };
    }),

  addMessage: (msg) =>
    set((state) => ({
      messages: [...state.messages.slice(-199), msg],
      unreadChatCount:
        state.chatOpen || msg.system ? state.unreadChatCount : state.unreadChatCount + 1,
    })),

  addReaction: (emoji, senderId, senderName, id) =>
    set((state) => {
      const reaction: FloatingReaction = {
        id: id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        emoji,
        senderId,
        senderName,
        xPercent: 18 + Math.random() * 64,
        createdAt: Date.now(),
      };
      return { reactions: [...state.reactions.slice(-24), reaction] };
    }),

  removeReaction: (id) =>
    set((state) => ({
      reactions: state.reactions.filter((r) => r.id !== id),
    })),

  pushToast: (level, title, detail) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [
        ...state.toasts.slice(-4),
        { id, level, title, detail, createdAt: Date.now() },
      ],
    }));
    return id;
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  setChatOpen: (chatOpen) =>
    set((state) => ({
      chatOpen,
      unreadChatCount: chatOpen ? 0 : state.unreadChatCount,
    })),

  setSourceModalOpen: (sourceModalOpen) => set({ sourceModalOpen }),

  setIsFullscreen: (isFullscreen) => set({ isFullscreen }),

  resetRoom: () =>
    set((state) => {
      if (state.localFileUrl) {
        try {
          URL.revokeObjectURL(state.localFileUrl);
        } catch {
          // Ignore already revoked URLs
        }
      }
      return { ...initialState };
    }),
}));
