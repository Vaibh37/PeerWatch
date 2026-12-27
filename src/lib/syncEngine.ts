import type {
  PeerProfile,
  PlayerAdapter,
  SyncEventType,
  SyncPayload,
  SyncStatus,
  VideoMode,
} from '../types';

export interface PendingLocalCommand {
  type: 'play' | 'pause' | 'seek';
  targetTime: number;
  issuedAt: number;
  expiresAt: number;
}

export interface RemoteAppliedState {
  seq: number;
  sourceRev: number;
  hostEpoch: number;
  isPlaying: boolean;
  targetTime: number;
  appliedAt: number;
}

export interface SyncApplyResult {
  applied: boolean;
  reason?: string;
  action: 'none' | 'nudge' | 'seek' | 'play-state';
  driftSeconds: number;
  playbackRate: number;
  status: SyncStatus;
  autoplayBlocked?: boolean;
}

export interface HostFailoverResult {
  nextHostId: string | null;
  shouldPause: boolean;
  reason?: string;
}

const HTML5_IGNORE_DRIFT_S = 0.15;
const HTML5_HARD_SEEK_DRIFT_S = 0.8;
const YOUTUBE_SEEK_DRIFT_S = 0.35;
const YOUTUBE_SEEK_COOLDOWN_MS = 1500;
const COMMAND_SUPPRESSION_MS = 650;

export function hasFineGrainedRates(availableRates: number[]): boolean {
  const hasSlow = availableRates.some((r) => Math.abs(r - 0.95) < 0.01);
  const hasFast = availableRates.some((r) => Math.abs(r - 1.05) < 0.01);
  return hasSlow && hasFast;
}

export function resolveHostFailover(
  peers: PeerProfile[],
  departedHostId: string,
  mode: VideoMode
): HostFailoverResult {
  const remaining = peers.filter((p) => p.id !== departedHostId);

  if (mode === 'local-stream') {
    const fileHolder = remaining
      .filter((p) => p.hasLocalFile)
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))[0];

    if (!fileHolder) {
      return {
        nextHostId: null,
        shouldPause: true,
        reason: 'Host disconnected. Waiting for reconnection or a new video.',
      };
    }

    return {
      nextHostId: fileHolder.id,
      shouldPause: false,
    };
  }

  if (remaining.length === 0) {
    return {
      nextHostId: null,
      shouldPause: true,
      reason: 'No peers remaining in room',
    };
  }

  const nextHost = [...remaining].sort(
    (a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id)
  )[0];

  return {
    nextHostId: nextHost.id,
    shouldPause: false,
  };
}

export class SyncEngine {
  private currentSourceRev = 0;
  private currentHostEpoch = 0;
  private hostSeq = 0;
  private lastAppliedSeq = 0;
  private lastSeekCorrectionAt = 0;
  private pendingLocalCommand: PendingLocalCommand | null = null;
  private remoteAppliedState: RemoteAppliedState | null = null;

  public getSourceRev(): number {
    return this.currentSourceRev;
  }

  public getHostEpoch(): number {
    return this.currentHostEpoch;
  }

  public setHostEpoch(epoch: number): void {
    const next = Math.max(0, Math.floor(epoch));
    if (next > this.currentHostEpoch) {
      this.currentHostEpoch = next;
      this.lastAppliedSeq = 0;
    }
  }

  public bumpHostEpoch(): number {
    this.currentHostEpoch += 1;
    this.hostSeq = 0;
    this.lastAppliedSeq = 0;
    this.pendingLocalCommand = null;
    this.remoteAppliedState = null;
    return this.currentHostEpoch;
  }

  public getLastAppliedSeq(): number {
    return this.lastAppliedSeq;
  }

  public getHostSeq(): number {
    return this.hostSeq;
  }

  public getRemoteAppliedState(): RemoteAppliedState | null {
    return this.remoteAppliedState;
  }

  public resetForSource(sourceRev: number, hostEpoch?: number): void {
    this.currentSourceRev = Math.max(0, sourceRev);
    if (hostEpoch !== undefined && hostEpoch > this.currentHostEpoch) {
      this.currentHostEpoch = hostEpoch;
    }
    this.lastAppliedSeq = 0;
    this.lastSeekCorrectionAt = 0;
    this.pendingLocalCommand = null;
    this.remoteAppliedState = null;
  }

  public recordPendingLocalCommand(
    type: 'play' | 'pause' | 'seek',
    targetTime: number,
    nowMs = Date.now()
  ): void {
    this.pendingLocalCommand = {
      type,
      targetTime,
      issuedAt: nowMs,
      expiresAt: nowMs + COMMAND_SUPPRESSION_MS,
    };
  }

  public shouldSuppressPlayerEvent(
    eventType: 'play' | 'pause' | 'seek',
    currentTime: number,
    nowMs = Date.now()
  ): boolean {
    if (this.pendingLocalCommand) {
      if (nowMs > this.pendingLocalCommand.expiresAt) {
        this.pendingLocalCommand = null;
      } else if (this.pendingLocalCommand.type === eventType) {
        if (
          eventType !== 'seek' ||
          Math.abs(currentTime - this.pendingLocalCommand.targetTime) < 0.75
        ) {
          this.pendingLocalCommand = null;
          return true;
        }
      }
    }

    if (
      this.remoteAppliedState &&
      nowMs - this.remoteAppliedState.appliedAt < COMMAND_SUPPRESSION_MS
    ) {
      if (eventType === 'play' && this.remoteAppliedState.isPlaying) return true;
      if (eventType === 'pause' && !this.remoteAppliedState.isPlaying) return true;
      if (
        eventType === 'seek' &&
        Math.abs(currentTime - this.remoteAppliedState.targetTime) < 0.75
      ) {
        return true;
      }
    }

    return false;
  }

  public buildOutgoingPayload(
    type: SyncEventType,
    hostId: string,
    adapter: PlayerAdapter,
    overrides?: Partial<Pick<SyncPayload, 'time' | 'isPlaying' | 'playbackRate'>>,
    nowMs = Date.now()
  ): SyncPayload {
    this.hostSeq += 1;
    return {
      seq: this.hostSeq,
      sourceRev: this.currentSourceRev,
      hostEpoch: this.currentHostEpoch,
      hostId,
      type,
      time: overrides?.time ?? adapter.getCurrentTime(),
      isPlaying: overrides?.isPlaying ?? !adapter.isPaused(),
      playbackRate: overrides?.playbackRate ?? adapter.getPlaybackRate(),
      sentAt: nowMs,
    };
  }

  public async applyIncomingPayload(
    payload: SyncPayload,
    adapter: PlayerAdapter,
    rttMs = 0,
    nowMs = Date.now()
  ): Promise<SyncApplyResult> {
    // Reject messages from superseded host epochs (prevents split-brain after failover)
    if (payload.hostEpoch < this.currentHostEpoch) {
      return {
        applied: false,
        reason: 'stale-host-epoch',
        action: 'none',
        driftSeconds: 0,
        playbackRate: adapter.getPlaybackRate(),
        status: 'synced',
      };
    }

    if (payload.sourceRev < this.currentSourceRev) {
      return {
        applied: false,
        reason: 'stale-source-rev',
        action: 'none',
        driftSeconds: 0,
        playbackRate: adapter.getPlaybackRate(),
        status: 'synced',
      };
    }

    if (payload.hostEpoch > this.currentHostEpoch) {
      this.currentHostEpoch = payload.hostEpoch;
      this.lastAppliedSeq = 0;
    }

    if (payload.sourceRev > this.currentSourceRev) {
      this.currentSourceRev = payload.sourceRev;
      this.lastAppliedSeq = 0;
    }

    if (payload.seq <= this.lastAppliedSeq) {
      return {
        applied: false,
        reason: 'stale-or-duplicate-seq',
        action: 'none',
        driftSeconds: 0,
        playbackRate: adapter.getPlaybackRate(),
        status: 'synced',
      };
    }

    this.lastAppliedSeq = Math.max(this.lastAppliedSeq, payload.seq);

    const oneWayLatencyS = Math.max(0, Math.min(2, rttMs / 2000));
    const targetTime = payload.isPlaying
      ? payload.time + oneWayLatencyS * (payload.playbackRate || 1)
      : payload.time;

    const currentTime = adapter.getCurrentTime();
    const drift = targetTime - currentTime;
    const absDrift = Math.abs(drift);

    let action: SyncApplyResult['action'] = 'none';
    let appliedRate = 1.0;
    let status: SyncStatus = 'synced';
    let autoplayBlocked = false;

    const forceSeek =
      payload.type === 'seek' ||
      payload.type === 'state-response' ||
      payload.type === 'pause';

    if (adapter.kind === 'html5') {
      if (forceSeek && absDrift >= HTML5_IGNORE_DRIFT_S) {
        this.recordPendingLocalCommand('seek', targetTime, nowMs);
        adapter.seekTo(targetTime);
        adapter.setPlaybackRate(1.0);
        action = 'seek';
        status = 'syncing';
      } else if (absDrift < HTML5_IGNORE_DRIFT_S) {
        if (Math.abs(adapter.getPlaybackRate() - 1.0) > 0.005) {
          adapter.setPlaybackRate(1.0);
        }
        appliedRate = 1.0;
        status = 'synced';
      } else if (absDrift <= HTML5_HARD_SEEK_DRIFT_S && payload.isPlaying) {
        const nudgeRate = drift > 0 ? 1.05 : 0.95;
        adapter.setPlaybackRate(nudgeRate);
        appliedRate = nudgeRate;
        action = 'nudge';
        status = 'syncing';
      } else {
        this.recordPendingLocalCommand('seek', targetTime, nowMs);
        adapter.seekTo(targetTime);
        adapter.setPlaybackRate(1.0);
        appliedRate = 1.0;
        action = 'seek';
        status = 'syncing';
      }
    } else {
      const availableRates = adapter.getAvailablePlaybackRates();
      const canNudge = hasFineGrainedRates(availableRates);

      if (canNudge && payload.isPlaying && !forceSeek) {
        if (absDrift < HTML5_IGNORE_DRIFT_S) {
          if (Math.abs(adapter.getPlaybackRate() - 1.0) > 0.005) {
            adapter.setPlaybackRate(1.0);
          }
          appliedRate = 1.0;
          status = 'synced';
        } else if (absDrift <= HTML5_HARD_SEEK_DRIFT_S) {
          const nudgeRate = drift > 0 ? 1.05 : 0.95;
          adapter.setPlaybackRate(nudgeRate);
          appliedRate = nudgeRate;
          action = 'nudge';
          status = 'syncing';
        } else {
          this.recordPendingLocalCommand('seek', targetTime, nowMs);
          adapter.seekTo(targetTime);
          adapter.setPlaybackRate(1.0);
          this.lastSeekCorrectionAt = nowMs;
          appliedRate = 1.0;
          action = 'seek';
          status = 'syncing';
        }
      } else {
        if (Math.abs(adapter.getPlaybackRate() - 1.0) > 0.005) {
          adapter.setPlaybackRate(1.0);
        }
        appliedRate = 1.0;

        const cooldownElapsed = nowMs - this.lastSeekCorrectionAt >= YOUTUBE_SEEK_COOLDOWN_MS;
        if (absDrift >= YOUTUBE_SEEK_DRIFT_S && (forceSeek || cooldownElapsed)) {
          this.recordPendingLocalCommand('seek', targetTime, nowMs);
          adapter.seekTo(targetTime);
          this.lastSeekCorrectionAt = nowMs;
          action = 'seek';
          status = 'syncing';
        } else {
          status = absDrift < YOUTUBE_SEEK_DRIFT_S ? 'synced' : 'syncing';
        }
      }
    }

    if (payload.type === 'buffering') {
      status = 'buffering';
    }

    if (payload.isPlaying && adapter.isPaused()) {
      this.recordPendingLocalCommand('play', targetTime, nowMs);
      try {
        await adapter.play();
        if (action === 'none') action = 'play-state';
      } catch {
        autoplayBlocked = true;
      }
    } else if (!payload.isPlaying && !adapter.isPaused()) {
      this.recordPendingLocalCommand('pause', targetTime, nowMs);
      adapter.pause();
      if (action === 'none') action = 'play-state';
    }

    this.remoteAppliedState = {
      seq: payload.seq,
      sourceRev: payload.sourceRev,
      hostEpoch: payload.hostEpoch,
      isPlaying: payload.isPlaying,
      targetTime,
      appliedAt: nowMs,
    };

    return {
      applied: true,
      action,
      driftSeconds: drift,
      playbackRate: appliedRate,
      status,
      autoplayBlocked,
    };
  }
}
