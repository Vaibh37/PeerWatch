import { joinRoom, type Room, type JsonValue, type MessageAction } from 'trystero';
import { resolveIceConfig } from './iceConfig';
import { setRelayPreference } from './roomSecret';
import { getSelectedIcePath } from './icePath';
import {
  validateChatPayload,
  validatePeerPresencePayload,
  validateReactionPayload,
  validateSourceChangePayload,
  validateStateRequestPayload,
  validateSyncPayload,
} from './p2pValidation';
import type {
  ChatPayload,
  ConnectionStatus,
  PeerPresencePayload,
  ReactionPayload,
  RoomCredentials,
  SourceChangePayload,
  StateRequestPayload,
  StreamStats,
  SyncPayload,
} from '../types';

const APP_ID = 'peerwatch-v2.1-p2p';
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 8000];
const STATS_INTERVAL_MS = 3000;
const DISCONNECT_GRACE_MS = 8000;
const JOIN_WAIT_MS = 15000;
const PING_INTERVAL_MS = 5000;
const MAX_VIDEO_BITRATE_BPS = 2_500_000;
const DEGRADED_VIDEO_BITRATE_BPS = 900_000;

export interface P2PCallbacks {
  onIdentity?: (peerId: string, previousPeerId: string) => void;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onSync: (payload: SyncPayload, peerId: string) => void;
  onSourceChange: (payload: SourceChangePayload, peerId: string) => void;
  onStateRequest: (payload: StateRequestPayload, peerId: string) => void;
  onPresence: (payload: PeerPresencePayload, peerId: string) => void;
  onChat: (payload: ChatPayload, peerId: string) => void;
  onReaction: (payload: ReactionPayload, peerId: string) => void;
  onMovieStream: (stream: MediaStream, peerId: string) => void;
  onVoiceStream: (stream: MediaStream, peerId: string) => void;
  onConnectionStatus: (status: ConnectionStatus, detail?: string) => void;
  onPeerRtt: (peerId: string, rttMs: number) => void;
  onStreamStats: (stats: StreamStats) => void;
  onInvalidMessage?: (channel: string, peerId: string) => void;
}

export interface CleanupRegistry {
  addTimer(id: number): void;
  addInterval(id: number): void;
  addObjectUrl(url: string): void;
  addStream(stream: MediaStream): void;
  addCleanupFn(fn: () => void): void;
  cleanupAll(): void;
}

export function createCleanupRegistry(): CleanupRegistry {
  const timers = new Set<number>();
  const intervals = new Set<number>();
  const objectUrls = new Set<string>();
  const streams = new Set<MediaStream>();
  const fns = new Set<() => void>();

  return {
    addTimer(id: number) {
      timers.add(id);
    },
    addInterval(id: number) {
      intervals.add(id);
    },
    addObjectUrl(url: string) {
      objectUrls.add(url);
    },
    addStream(stream: MediaStream) {
      streams.add(stream);
    },
    addCleanupFn(fn: () => void) {
      fns.add(fn);
    },
    cleanupAll() {
      for (const id of timers) clearTimeout(id);
      timers.clear();

      for (const id of intervals) clearInterval(id);
      intervals.clear();

      for (const url of objectUrls) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore already revoked URLs
        }
      }
      objectUrls.clear();

      for (const stream of streams) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore already stopped tracks
          }
        }
      }
      streams.clear();

      for (const fn of fns) {
        try {
          fn();
        } catch {
          // Best-effort deterministic teardown
        }
      }
      fns.clear();
    },
  };
}

export class PeerWatchClient {
  public localPeerId = '';
  private room: Room | null = null;
  private credentials: RoomCredentials | null = null;
  private callbacks: P2PCallbacks;
  private hasTurn = false;
  private preferRelay = false;
  private relayOnly = false;
  private relayExplicit = false;
  private relayUnavailable = false;
  private directNegotiationRetried = false;
  private expectsPartner = false;
  private waitingRetried = false;
  private joinWaitTimer: number | null = null;
  private opening = false;
  private interruptedPeers = new Set<string>();
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private statsInterval: number | null = null;
  private pingInterval: number | null = null;
  private destroyed = false;
  private activeMovieStream: MediaStream | null = null;
  private activeVoiceStream: MediaStream | null = null;
  private monitoredPcs = new WeakSet<RTCPeerConnection>();
  private peerConnections = new Map<string, RTCPeerConnection>();
  private pcCleanups: Array<() => void> = [];
  private notifiedLeftPeers = new Set<string>();
  private disconnectGraceTimers = new Map<string, number>();
  private prevPacketsLost = 0;
  private prevPacketsSent = 0;
  private prevBytesSent = 0;
  private prevStatsTimestamp = 0;
  private isBitrateDegraded = false;

  private sendSyncAction: MessageAction<JsonValue> | null = null;
  private sendSourceAction: MessageAction<JsonValue> | null = null;
  private sendStateReqAction: MessageAction<JsonValue> | null = null;
  private sendPresenceAction: MessageAction<JsonValue> | null = null;
  private sendChatAction: MessageAction<JsonValue> | null = null;
  private sendReactionAction: MessageAction<JsonValue> | null = null;

  constructor(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  public getHasTurn(): boolean {
    return this.hasTurn;
  }

  public async connect(credentials: RoomCredentials, expectsPartner = false): Promise<void> {
    this.destroyed = false;
    this.credentials = credentials;
    this.reconnectAttempt = 0;
    this.preferRelay = false;
    this.relayExplicit = new URLSearchParams(window.location.search).get('relay') === '1';
    this.relayUnavailable = false;
    this.directNegotiationRetried = false;
    this.expectsPartner = expectsPartner;
    this.waitingRetried = false;
    await this.tryOpenRoom();
  }

  private async tryOpenRoom(): Promise<void> {
    if (this.destroyed || this.opening) return;
    this.opening = true;
    try {
      await this.openRoom();
    } catch {
      this.scheduleReconnect(true);
    } finally {
      this.opening = false;
    }
  }

  // Explicitly retry without losing the room secret or the locally loaded file.
  public retryWithRelay(): void {
    if (this.destroyed || this.opening || !this.credentials) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.preferRelay = true;
    this.relayExplicit = true;
    this.relayUnavailable = false;
    this.reconnectAttempt = 0;
    this.clearJoinWait();
    this.scheduleReconnect(false);
  }

  public retryDirect(): void {
    if (this.destroyed || this.opening || !this.credentials) return;
    this.cancelReconnect();
    this.clearJoinWait();
    setRelayPreference(false);
    this.preferRelay = false;
    this.relayExplicit = false;
    this.relayUnavailable = false;
    this.directNegotiationRetried = false;
    this.waitingRetried = false;
    this.reconnectAttempt = 0;
    this.scheduleReconnect(false);
  }

  private async openRoom(): Promise<void> {
    if (this.destroyed || !this.credentials) return;

    const needsRelay = this.relayExplicit || this.preferRelay;
    this.callbacks.onConnectionStatus(
      this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting',
      needsRelay ? 'Checking relay availability' : 'Connecting directly'
    );

    // An explicit empty endpoint resolves STUN only: no challenge or TURN request.
    // Escalate only on a failed peer negotiation, sustained interruption or explicit choice.
    let ice = needsRelay ? await resolveIceConfig() : await resolveIceConfig('');
    if (this.destroyed || !this.credentials) return;

    let fallbackDetail: string | undefined;
    if (needsRelay && !ice.hasTurn) {
      const reason = ice.turnError ?? 'no relay credentials';
      this.hasTurn = false;
      if (this.relayExplicit) {
        this.callbacks.onConnectionStatus('failed', `TURN unavailable: ${reason}. Retry with TURN or connect directly.`);
        return;
      }
      // An automatic relay attempt must never abandon the room when verification fails.
      this.preferRelay = false;
      this.relayUnavailable = true;
      fallbackDetail = `TURN unavailable: ${reason}. Retrying directly.`;
      ice = await resolveIceConfig('');
      if (this.destroyed || !this.credentials) return;
    }
    this.hasTurn = ice.hasTurn;
    this.relayOnly = needsRelay && ice.hasTurn;
    this.callbacks.onConnectionStatus('connecting', fallbackDetail ?? (
      this.relayOnly ? 'TURN relay enabled. Waiting for partner.'
        : 'Direct connection. Waiting for partner.'));
    const rawRelays = (import.meta.env.VITE_NOSTR_RELAYS as string | undefined) ?? '';
    const relayUrls = rawRelays
      .split(',')
      .map((u) => u.trim())
      .filter((u) => /^wss?:\/\//i.test(u));

    const room = joinRoom(
      {
        appId: APP_ID,
        password: this.credentials.secret,
        rtcConfig: { ...ice.rtcConfig, ...(this.relayOnly ? { iceTransportPolicy: 'relay' as const } : {}) },
        identity: 'none',
        maxUsers: 2,
        maxReceiveBytes: 64 * 1024,
        ...(relayUrls.length > 0
          ? { relayConfig: { urls: relayUrls, redundancy: Math.min(relayUrls.length, 5) } }
          : {}),
      },
      this.credentials.roomId
    );
    this.room = room;
    const self = await room.getSelf();
    if (this.destroyed || this.room !== room) return;
    const previousPeerId = this.localPeerId;
    this.localPeerId = self.peerId;
    this.callbacks.onIdentity?.(self.peerId, previousPeerId);

    const sendSync = room.makeAction<JsonValue>('pw-sync');
    const sendSource = room.makeAction<JsonValue>('pw-source');
    const sendStateReq = room.makeAction<JsonValue>('pw-state-req');
    const sendPresence = room.makeAction<JsonValue>('pw-presence');
    const sendChat = room.makeAction<JsonValue>('pw-chat');
    const sendReaction = room.makeAction<JsonValue>('pw-react');

    this.sendSyncAction = sendSync;
    this.sendSourceAction = sendSource;
    this.sendStateReqAction = sendStateReq;
    this.sendPresenceAction = sendPresence;
    this.sendChatAction = sendChat;
    this.sendReactionAction = sendReaction;

    sendSync.onMessage((data, { peerId }) => {
      const validated = validateSyncPayload(data);
      if (!validated || validated.hostId !== peerId) {
        this.callbacks.onInvalidMessage?.('pw-sync', peerId);
        return;
      }
      this.callbacks.onSync(validated, peerId);
    });
    sendSource.onMessage((data, { peerId }) => {
      const validated = validateSourceChangePayload(data);
      if (!validated || validated.hostId !== peerId) {
        this.callbacks.onInvalidMessage?.('pw-source', peerId);
        return;
      }
      this.callbacks.onSourceChange(validated, peerId);
    });
    sendStateReq.onMessage((data, { peerId }) => {
      const validated = validateStateRequestPayload(data);
      if (!validated || validated.requesterId !== peerId) {
        this.callbacks.onInvalidMessage?.('pw-state-req', peerId);
        return;
      }
      this.callbacks.onStateRequest(validated, peerId);
    });
    sendPresence.onMessage((data, { peerId }) => {
      const validated = validatePeerPresencePayload(data);
      if (!validated) {
        this.callbacks.onInvalidMessage?.('pw-presence', peerId);
        return;
      }
      this.callbacks.onPresence(validated, peerId);
    });
    sendChat.onMessage((data, { peerId }) => {
      const validated = validateChatPayload(data);
      if (!validated) {
        this.callbacks.onInvalidMessage?.('pw-chat', peerId);
        return;
      }
      this.callbacks.onChat(validated, peerId);
    });
    sendReaction.onMessage((data, { peerId }) => {
      const validated = validateReactionPayload(data);
      if (!validated) {
        this.callbacks.onInvalidMessage?.('pw-react', peerId);
        return;
      }
      this.callbacks.onReaction(validated, peerId);
    });

    room.onPeerJoin(({ peerId }) => {
      if (this.destroyed || this.room !== room) return;
      this.notifiedLeftPeers.delete(peerId);
      this.interruptedPeers.delete(peerId);
      this.cancelReconnect();
      this.clearJoinWait();
      this.expectsPartner = false;
      this.directNegotiationRetried = false;
      this.relayUnavailable = false;
      const pendingTimer = this.disconnectGraceTimers.get(peerId);
      if (pendingTimer !== undefined) {
        clearTimeout(pendingTimer);
        this.disconnectGraceTimers.delete(peerId);
      }
      this.reconnectAttempt = 0;
      this.callbacks.onConnectionStatus('connected');
      this.callbacks.onPeerJoin(peerId);
      this.attachPeerConnectionMonitors();

      if (this.activeMovieStream) {
        void room.addStream(this.activeMovieStream, { target: peerId, metadata: { kind: 'movie' } }).catch(() => {});
      }
      if (this.activeVoiceStream) {
        void room.addStream(this.activeVoiceStream, { target: peerId, metadata: { kind: 'voice' } }).catch(() => {});
      }
    }, { replay: true });

    room.onPeerLeave(({ peerId }) => {
      if (this.destroyed || this.room !== room) return;
      const pc = this.peerConnections.get(peerId);
      this.peerConnections.delete(peerId);
      // Trystero can emit leave before our event listener sees a terminal ICE state.
      const interrupted = this.interruptedPeers.delete(peerId) ||
        pc?.connectionState === 'failed' || pc?.iceConnectionState === 'failed' ||
        pc?.connectionState === 'disconnected' || pc?.iceConnectionState === 'disconnected';
      this.emitPeerLeaveOnce(peerId);
      if (interrupted) this.recoverViaRelay();
    });

    room.onPeerStream((stream, { peerId, metadata }) => {
      if (this.destroyed || this.room !== room) return;
      const metaObj =
        metadata && typeof metadata === 'object' && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>)
          : null;
      const kind = metaObj?.kind;

      if (kind === 'voice' || (kind !== 'movie' && stream.getVideoTracks().length === 0)) {
        this.callbacks.onVoiceStream(stream, peerId);
      } else {
        this.callbacks.onMovieStream(stream, peerId);
      }
    });

    room.onError((error) => {
      if (this.destroyed || this.room !== room) return;
      // Losing a signaling relay does not mean an established WebRTC link has failed.
      const hasConnectedPeer = Object.values(room.getPeers()).some(({ connection }) =>
        connection?.connectionState === 'connected');
      if (hasConnectedPeer) return;
      if (error.code === 'identity-failed' || error.code === 'relay-failed') {
        this.scheduleReconnect(true);
      } else if (error.code === 'peer-connect-failed') {
        this.recoverViaRelay(true);
      }
    });
    this.startMonitoringLoops();
    this.startJoinWait(room);
  }

  private emitPeerLeaveOnce(peerId: string): void {
    const pendingTimer = this.disconnectGraceTimers.get(peerId);
    if (pendingTimer !== undefined) {
      clearTimeout(pendingTimer);
      this.disconnectGraceTimers.delete(peerId);
    }
    if (this.notifiedLeftPeers.has(peerId)) return;
    this.notifiedLeftPeers.add(peerId);
    this.callbacks.onPeerLeave(peerId);
    if (Object.keys(this.room?.getPeers() ?? {}).every((id) => this.notifiedLeftPeers.has(id))) {
      this.callbacks.onConnectionStatus('connecting');
    }
  }

  private attachPeerConnectionMonitors(): void {
    if (!this.room) return;
    const room = this.room;
    const peers = room.getPeers();
    for (const [peerId, info] of Object.entries(peers)) {
      const pc = info.connection;
      if (!pc) continue;
      this.peerConnections.set(peerId, pc);
      if (this.monitoredPcs.has(pc)) continue;
      this.monitoredPcs.add(pc);

      const handleState = () => {
        if (this.destroyed || this.room !== room || room.getPeers()[peerId]?.connection !== pc) return;
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;

        if (iceState === 'failed' || connState === 'failed') {
          this.interruptedPeers.add(peerId);
          this.emitPeerLeaveOnce(peerId);
          this.recoverViaRelay();
        } else if (iceState === 'closed' || connState === 'closed') {
          const interrupted = this.interruptedPeers.delete(peerId);
          this.emitPeerLeaveOnce(peerId);
          if (interrupted) this.recoverViaRelay();
        } else if (iceState === 'disconnected' || connState === 'disconnected') {
          if (!this.disconnectGraceTimers.has(peerId)) {
            this.interruptedPeers.add(peerId);
            this.callbacks.onConnectionStatus('reconnecting', 'Network interrupted. Waiting for recovery.');
            const timerId = window.setTimeout(() => {
              this.disconnectGraceTimers.delete(peerId);
              if (this.destroyed || this.room !== room || room.getPeers()[peerId]?.connection !== pc) return;
              if (pc.iceConnectionState === 'disconnected' || pc.connectionState === 'disconnected') {
                this.emitPeerLeaveOnce(peerId);
                this.recoverViaRelay();
              }
            }, DISCONNECT_GRACE_MS);
            this.disconnectGraceTimers.set(peerId, timerId);
          }
        } else if (connState === 'connected' && (iceState === 'connected' || iceState === 'completed')) {
          const pendingTimer = this.disconnectGraceTimers.get(peerId);
          if (pendingTimer !== undefined) {
            clearTimeout(pendingTimer);
            this.disconnectGraceTimers.delete(peerId);
          }
          this.interruptedPeers.delete(peerId);
          this.cancelReconnect();
          this.reconnectAttempt = 0;
          if (this.notifiedLeftPeers.delete(peerId)) this.callbacks.onPeerJoin(peerId);
          this.callbacks.onConnectionStatus('connected');
        }
      };

      pc.addEventListener('iceconnectionstatechange', handleState);
      pc.addEventListener('connectionstatechange', handleState);

      this.pcCleanups.push(() => {
        pc.removeEventListener('iceconnectionstatechange', handleState);
        pc.removeEventListener('connectionstatechange', handleState);
      });
    }
  }

  private clearJoinWait(): void {
    if (this.joinWaitTimer !== null) clearTimeout(this.joinWaitTimer);
    this.joinWaitTimer = null;
  }

  private startJoinWait(room: Room): void {
    this.clearJoinWait();
    if (!this.expectsPartner || Object.keys(room.getPeers()).length > 0) return;
    this.joinWaitTimer = window.setTimeout(() => {
      this.joinWaitTimer = null;
      if (this.destroyed || this.room !== room || Object.keys(room.getPeers()).length > 0 || this.reconnectTimer !== null) return;
      // Only a joining guest expects an already-open partner. An empty room created
      // by its host should wait indefinitely without triggering verification.
      if (!this.waitingRetried && !this.relayOnly && !this.relayExplicit) {
        this.waitingRetried = true;
        this.directNegotiationRetried = true;
        this.scheduleReconnect(false);
      } else {
        this.callbacks.onConnectionStatus('connecting', 'Partner not reached. Check both devices use the same invite, or retry the connection.');
      }
    }, JOIN_WAIT_MS);
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private recoverViaRelay(retryDirectFirst = false): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    this.clearJoinWait();
    // Public signaling can produce transient negotiation failures. Give direct ICE
    // another chance before requiring a challenge for an initial connection.
    if (retryDirectFirst && !this.relayExplicit && !this.preferRelay && !this.directNegotiationRetried) {
      this.directNegotiationRetried = true;
    } else if (!this.relayUnavailable) {
      this.preferRelay = true;
    }
    this.scheduleReconnect(true);
  }

  private scheduleReconnect(isHardFailure: boolean): void {
    if (this.destroyed || this.reconnectTimer !== null) return;

    if (this.reconnectAttempt >= RECONNECT_BACKOFF_MS.length) {
      const natMessage = this.hasTurn
        ? 'Connection failed after 5 retries. Check network connectivity and try rejoining.'
        : 'Connection failed. Check network connectivity or tap Retry with TURN.';
      this.callbacks.onConnectionStatus('failed', natMessage);
      return;
    }

    const delay = RECONNECT_BACKOFF_MS[this.reconnectAttempt];
    this.reconnectAttempt += 1;

    const detail = isHardFailure
      ? `Connection failed. Retrying in ${Math.round(delay / 1000)}s (${this.reconnectAttempt}/${RECONNECT_BACKOFF_MS.length}).`
      : `Connection interrupted. Reconnecting in ${Math.round(delay / 1000)}s (${this.reconnectAttempt}/${RECONNECT_BACKOFF_MS.length}).`;
    this.callbacks.onConnectionStatus('reconnecting', detail);

    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.destroyed) return;
      await this.teardownRoomOnly();
      await this.tryOpenRoom();
    }, delay);
  }

  private startMonitoringLoops(): void {
    this.clearMonitoringLoops();

    this.pingInterval = window.setInterval(() => {
      if (!this.room || this.destroyed) return;
      const peers = Object.keys(this.room.getPeers());
      for (const peerId of peers) {
        this.room
          .ping(peerId)
          .then((ms) => {
            if (!this.destroyed && Number.isFinite(ms)) {
              this.callbacks.onPeerRtt(peerId, Math.round(ms));
            }
          })
          .catch(() => {
            // Ignore transient ping errors
          });
      }
    }, PING_INTERVAL_MS);

    this.statsInterval = window.setInterval(() => {
      void this.pollStatsAndAdaptBitrate();
    }, STATS_INTERVAL_MS);
  }

  private clearMonitoringLoops(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.statsInterval !== null) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
  }

  private async pollStatsAndAdaptBitrate(): Promise<void> {
    if (!this.room || this.destroyed) return;
    const pcs = Object.values(this.room.getPeers()).flatMap(({ connection }) => connection ? [connection] : []);
    if (pcs.length === 0) return;

    const pc = pcs[0];
    try {
      const report = await pc.getStats();
      let rttMs: number | null = null;
      const icePath = getSelectedIcePath(report);
      let jitterMs: number | null = null;
      let packetLossPct: number | null = null;
      let droppedFrames: number | null = null;
      let bitrateKbps: number | null = null;

      let packetsLost = 0;
      let packetsSent = 0;
      let bytesSent = 0;
      let nowTs = 0;

      report.forEach((stat) => {
        if (stat.type === 'candidate-pair' && stat.state === 'succeeded') {
          if (typeof stat.currentRoundTripTime === 'number') {
            rttMs = Math.round(stat.currentRoundTripTime * 1000);
          }
        }
        if (stat.type === 'remote-inbound-rtp' && stat.kind === 'video') {
          if (typeof stat.packetsLost === 'number') packetsLost += stat.packetsLost;
          if (typeof stat.jitter === 'number') jitterMs = Math.round(stat.jitter * 1000);
          if (typeof stat.roundTripTime === 'number' && rttMs === null) {
            rttMs = Math.round(stat.roundTripTime * 1000);
          }
        }
        if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
          if (typeof stat.packetsSent === 'number') packetsSent += stat.packetsSent;
          if (typeof stat.bytesSent === 'number') bytesSent += stat.bytesSent;
          if (typeof stat.timestamp === 'number') nowTs = stat.timestamp;
        }
        if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
          if (typeof stat.framesDropped === 'number') droppedFrames = stat.framesDropped;
          if (typeof stat.jitter === 'number' && jitterMs === null) {
            jitterMs = Math.round(stat.jitter * 1000);
          }
        }
      });

      const deltaSent = Math.max(0, packetsSent - this.prevPacketsSent);
      const deltaLost = Math.max(0, packetsLost - this.prevPacketsLost);
      if (deltaSent + deltaLost > 0) {
        packetLossPct = Number(((deltaLost / (deltaSent + deltaLost)) * 100).toFixed(1));
      }

      if (
        this.prevStatsTimestamp > 0 &&
        nowTs > this.prevStatsTimestamp &&
        bytesSent >= this.prevBytesSent
      ) {
        const dtSec = (nowTs - this.prevStatsTimestamp) / 1000;
        bitrateKbps = Math.round(((bytesSent - this.prevBytesSent) * 8) / (dtSec * 1000));
      }

      this.prevPacketsSent = packetsSent;
      this.prevPacketsLost = packetsLost;
      this.prevBytesSent = bytesSent;
      this.prevStatsTimestamp = nowTs;

      const shouldDegrade =
        (packetLossPct !== null && packetLossPct > 5) ||
        (rttMs !== null && rttMs > 350);

      if (this.activeMovieStream) {
        await this.applyVideoBitrateCap(pc, shouldDegrade);
      }

      if (this.destroyed || !this.room || pc.connectionState === 'closed') return;
      this.callbacks.onStreamStats({
        icePath,
        rttMs,
        packetLossPct,
        jitterMs,
        droppedFrames,
        bitrateKbps,
        degraded: this.isBitrateDegraded,
      });
    } catch {
      // Ignore stats polling failures on closing connections
    }
  }

  private async applyVideoBitrateCap(pc: RTCPeerConnection, degrade: boolean): Promise<void> {
    const senders = pc.getSenders();
    for (const sender of senders) {
      if (sender.track?.kind !== 'video') continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        const cap = degrade ? DEGRADED_VIDEO_BITRATE_BPS : MAX_VIDEO_BITRATE_BPS;
        if (params.encodings[0].maxBitrate === cap) continue;
        params.encodings[0].maxBitrate = degrade
          ? DEGRADED_VIDEO_BITRATE_BPS
          : MAX_VIDEO_BITRATE_BPS;
        params.encodings[0].scaleResolutionDownBy = degrade ? 1.5 : 1;
        await sender.setParameters(params);
        this.isBitrateDegraded = degrade;
      } catch {
        // Some browsers disallow setParameters before negotiation settles
      }
    }
  }

  public sendSync(payload: SyncPayload, targetPeerId?: string): void {
    void this.sendSyncAction?.send(payload as unknown as JsonValue, { target: targetPeerId ?? null })?.catch(() => {});
  }

  public sendSourceChange(payload: SourceChangePayload, targetPeerId?: string): void {
    void this.sendSourceAction?.send(payload as unknown as JsonValue, { target: targetPeerId ?? null })?.catch(() => {});
  }

  public sendStateRequest(payload: StateRequestPayload, targetPeerId?: string): void {
    void this.sendStateReqAction?.send(payload as unknown as JsonValue, { target: targetPeerId ?? null })?.catch(() => {});
  }

  public sendPresence(payload: PeerPresencePayload, targetPeerId?: string): void {
    void this.sendPresenceAction?.send(payload as unknown as JsonValue, { target: targetPeerId ?? null })?.catch(() => {});
  }

  public sendChat(payload: ChatPayload): void {
    void this.sendChatAction?.send(payload as unknown as JsonValue)?.catch(() => {});
  }

  public sendReaction(payload: ReactionPayload): void {
    void this.sendReactionAction?.send(payload as unknown as JsonValue)?.catch(() => {});
  }

  public publishMovieStream(stream: MediaStream | null): void {
    if (this.activeMovieStream === stream) return;
    if (this.activeMovieStream) {
      this.room?.removeStream(this.activeMovieStream);
      this.activeMovieStream.getTracks().forEach((track) => track.stop());
    }
    this.activeMovieStream = stream;
    if (stream && this.room) {
      void this.room.addStream(stream, { metadata: { kind: 'movie' } }).catch(() => {});
    }
  }

  public publishVoiceStream(stream: MediaStream | null): void {
    if (this.activeVoiceStream && this.room) {
      this.room.removeStream(this.activeVoiceStream);
    }
    this.activeVoiceStream = stream;
    if (stream && this.room) {
      void this.room.addStream(stream, { metadata: { kind: 'voice' } }).catch(() => {});
    }
  }

  private async teardownRoomOnly(): Promise<void> {
    this.clearMonitoringLoops();
    this.clearJoinWait();
    for (const timerId of this.disconnectGraceTimers.values()) {
      clearTimeout(timerId);
    }
    this.disconnectGraceTimers.clear();
    this.interruptedPeers.clear();
    this.peerConnections.clear();

    for (const fn of this.pcCleanups) fn();
    this.pcCleanups = [];

    const room = this.room;
    this.room = null; // Ignore stale callbacks while the old room closes.
    if (room) {
      if (!this.destroyed) {
        for (const peerId of Object.keys(room.getPeers())) this.emitPeerLeaveOnce(peerId);
      }
      try {
        await room.leave();
      } catch {
        // Ignore leave errors during teardown
      }
    }
    this.notifiedLeftPeers.clear();

    this.sendSyncAction = null;
    this.sendSourceAction = null;
    this.sendStateReqAction = null;
    this.sendPresenceAction = null;
    this.sendChatAction = null;
    this.sendReactionAction = null;
  }

  public async destroy(): Promise<void> {
    this.destroyed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.activeMovieStream) {
      for (const track of this.activeMovieStream.getTracks()) track.stop();
      this.activeMovieStream = null;
    }

    if (this.activeVoiceStream) {
      for (const track of this.activeVoiceStream.getTracks()) track.stop();
      this.activeVoiceStream = null;
    }

    await this.teardownRoomOnly();
    this.callbacks.onConnectionStatus('disconnected');
  }
}
