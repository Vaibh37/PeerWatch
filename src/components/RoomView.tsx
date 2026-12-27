import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, MessageSquare } from 'lucide-react';
import {
  compareFingerprints,
  computeFileFingerprint,
  probeVideoDuration,
} from '../lib/fileFingerprint';
import { PeerWatchClient } from '../lib/p2p';
import { resolveHostFailover, SyncEngine } from '../lib/syncEngine';
import { useAutoHide } from '../hooks/useAutoHide';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useVisibilitySync } from '../hooks/useVisibilitySync';
import { useVoiceCall } from '../hooks/useVoiceCall';
import { useRoomStore } from '../store/useRoomStore';
import type {
  MediaSource,
  PeerPresencePayload,
  PlayerAdapter,
  ReactionEmoji,
  RoomCredentials,
} from '../types';
import { AutoplayOverlay } from './AutoplayOverlay';
import { ControlBar } from './ControlBar';
import { CinemaWakeLayer } from './CinemaWakeLayer';
import { FloatingChat } from './FloatingChat';
import { ReactionOverlay } from './ReactionOverlay';
import { ReadyBanner } from './ReadyBanner';
import { SourceModal } from './SourceModal';
import { TopBar } from './TopBar';
import { VideoStage } from './VideoStage';

const HEARTBEAT_INTERVAL_MS = 2000;

interface RoomViewProps {
  credentials: RoomCredentials;
  displayName: string;
  expectsPartner: boolean;
  onExit: () => void;
}

export function RoomView({ credentials, displayName, expectsPartner, onExit }: RoomViewProps) {
  const fullscreenShellRef = useRef<HTMLDivElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<PeerWatchClient | null>(null);
  const syncEngineRef = useRef<SyncEngine>(new SyncEngine());
  const adapterRef = useRef<PlayerAdapter | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const pausedByPartnerBufferRef = useRef(false);
  const chatBeforeCinema = useRef<boolean | null>(null);

  const [remoteMovieStream, setRemoteMovieStream] = useState<MediaStream | null>(null);
  const [hoveringControls, setHoveringControls] = useState(false);
  const [typingInChat, setTypingInChat] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  const [mobileCinema, setMobileCinema] = useState(false);

  const localPeerId = useRoomStore((s) => s.localPeerId);
  const hostId = useRoomStore((s) => s.hostId);
  const source = useRoomStore((s) => s.source);
  const isPlaying = useRoomStore((s) => s.isPlaying);
  const autoplayBlocked = useRoomStore((s) => s.autoplayBlocked);
  const sourceModalOpen = useRoomStore((s) => s.sourceModalOpen);
  const setSourceModalOpen = useRoomStore((s) => s.setSourceModalOpen);
  const setIsFullscreen = useRoomStore((s) => s.setIsFullscreen);
  const isFullscreen = useRoomStore((s) => s.isFullscreen);
  const chatOpen = useRoomStore((s) => s.chatOpen);
  const setChatOpen = useRoomStore((s) => s.setChatOpen);
  const unreadChatCount = useRoomStore((s) => s.unreadChatCount);

  const isHost = Boolean(localPeerId && hostId === localPeerId);
  const canControlPlayback = isHost;

  const broadcastPresence = useCallback((targetPeerId?: string) => {
    const client = clientRef.current;
    if (!client) return;
    const state = useRoomStore.getState();
    const payload: PeerPresencePayload = {
      name: state.localName,
      joinedAt: state.localJoinedAt,
      hostEpoch: syncEngineRef.current.getHostEpoch(),
      isReady: state.localReady,
      isBuffering: state.localBuffering,
      isMicOn: state.localMicOn,
      hasLocalFile: state.hasLocalFile,
      fingerprint: state.localFingerprint,
    };
    client.sendPresence(payload, targetPeerId);
  }, []);

  const { toggleMic, attachRemoteVoice, removeRemoteVoice, cleanupAllVoice } =
    useVoiceCall({
      onPublishVoiceStream: (stream) => {
        clientRef.current?.publishVoiceStream(stream);
      },
      onMicStateChanged: () => {
        broadcastPresence();
      },
    });

  const connectionStatus = useRoomStore((s) => s.connectionStatus);
  const { controlsVisible, hideCursor, registerActivity } = useAutoHide({
    isPlaying,
    isSuspended: !isFullscreen || hoveringControls || typingInChat || sourceModalOpen || chatOpen,
  });

  const sendCurrentStateToPeer = useCallback((targetPeerId?: string) => {
    const client = clientRef.current;
    const adapter = adapterRef.current;
    const state = useRoomStore.getState();
    if (!client || state.hostId !== state.localPeerId) return;

    if (state.source.mode !== 'none') {
      client.sendSourceChange(
        {
          source: state.source,
          hostId: state.localPeerId,
          hostEpoch: syncEngineRef.current.getHostEpoch(),
          sentAt: Date.now(),
        },
        targetPeerId
      );
    }

    if (adapter) {
      const payload = syncEngineRef.current.buildOutgoingPayload(
        'state-response',
        state.localPeerId,
        adapter
      );
      client.sendSync(payload, targetPeerId);
    }
  }, []);

  // Initialize P2P Client & Deterministic Cleanup
  useEffect(() => {
    const store = useRoomStore.getState();

    const client = new PeerWatchClient({
      onIdentity: (peerId, previousPeerId) => {
        if (clientRef.current !== client) return;
        const state = useRoomStore.getState();
        useRoomStore.setState({ localPeerId: peerId, hostId: state.hostId === previousPeerId ? peerId : state.hostId });
      },
      onPeerJoin: (peerId) => {
        const s = useRoomStore.getState();
        s.upsertPeer(peerId, {});
        s.addMessage({
          id: `sys-join-${peerId}-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: 'Partner connected.',
          sentAt: Date.now(),
          system: true,
        });
        broadcastPresence(peerId);
        if (s.hostId === s.localPeerId) {
          sendCurrentStateToPeer(peerId);
        } else {
          client.sendStateRequest(
            { requesterId: s.localPeerId, sentAt: Date.now() },
            peerId
          );
        }
      },
      onPeerLeave: (peerId) => {
        const s = useRoomStore.getState();
        const departed = s.peers[peerId];
        pausedByPartnerBufferRef.current = false;
        if (s.hostId === peerId) setRemoteMovieStream(null);
        removeRemoteVoice(peerId);
        s.removePeer(peerId);

        s.addMessage({
          id: `sys-leave-${peerId}-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `${departed?.name ?? 'Partner'} disconnected.`,
          sentAt: Date.now(),
          system: true,
        });

        // Auto-pause if partner disconnects and setting is enabled
        if (
          s.autoPauseOnPartnerBuffer &&
          adapterRef.current &&
          !adapterRef.current.isPaused()
        ) {
          syncEngineRef.current.recordPendingLocalCommand(
            'pause',
            adapterRef.current.getCurrentTime()
          );
          adapterRef.current.pause();
          s.setPlaybackState({ isPlaying: false });
          s.pushToast(
            'warning',
            'Paused: partner disconnected',
            'Playback will resync when they reconnect.'
          );
        }

        // Deterministic host failover with monotonic hostEpoch bump
        if (s.hostId === peerId) {
          const allRemaining = [
            {
              id: s.localPeerId,
              name: s.localName,
              joinedAt: s.localJoinedAt,
              isHost: false,
              isReady: s.localReady,
              isBuffering: s.localBuffering,
              isSpeaking: s.localSpeaking,
              isMicOn: s.localMicOn,
              hasLocalFile: s.hasLocalFile,
              rttMs: 0,
              fingerprint: s.localFingerprint,
            },
            ...Object.values(useRoomStore.getState().peers),
          ];

          const failover = resolveHostFailover(allRemaining, peerId, s.source.mode);
          s.setHostId(failover.nextHostId);

          if (failover.nextHostId === s.localPeerId) {
            const nextEpoch = syncEngineRef.current.bumpHostEpoch();
            s.setHostEpoch(nextEpoch);
            s.pushToast(
              'info',
              'You are now the host',
              'Playback controls transferred to you.'
            );
            broadcastPresence();
          }

          if (
            failover.shouldPause &&
            adapterRef.current &&
            !adapterRef.current.isPaused()
          ) {
            syncEngineRef.current.recordPendingLocalCommand(
              'pause',
              adapterRef.current.getCurrentTime()
            );
            adapterRef.current.pause();
            s.setPlaybackState({ isPlaying: false });
          }

          if (failover.reason) {
            s.setHostDisconnectedNotice(failover.reason);
          }
        }
      },
      onSync: (payload, peerId) => {
        const adapter = adapterRef.current;
        if (!adapter) return;
        const s = useRoomStore.getState();
        if (payload.hostId !== peerId || peerId !== s.hostId ||
            payload.sourceRev !== s.source.sourceRev) return;
        if (s.source.mode === 'local-sync' && !s.hasLocalFile) return;
        const rttMs = s.peers[peerId]?.rttMs ?? 0;

        if (s.source.mode === 'local-stream') {
          if (payload.hostEpoch < s.hostEpoch) return;
          s.setPlaybackState({ currentTime: payload.time, isPlaying: payload.isPlaying });
          return;
        }
        void syncEngineRef.current
          .applyIncomingPayload(payload, adapter, rttMs)
          .then((res) => {
            if (!res.applied) return;
            const latest = useRoomStore.getState();
            if (payload.hostEpoch > latest.hostEpoch) {
              latest.setHostEpoch(payload.hostEpoch);
              latest.setHostId(payload.hostId);
            }
            latest.setSyncTelemetry(res.status, res.driftSeconds);
            if (res.autoplayBlocked) {
              latest.setAutoplayBlocked(true);
            }
          });
      },
      onSourceChange: (payload, peerId) => {
        const s = useRoomStore.getState();
        if (payload.hostId !== peerId) return;
        if (payload.hostEpoch < syncEngineRef.current.getHostEpoch()) {
          return;
        }
        if (
          payload.hostEpoch === syncEngineRef.current.getHostEpoch() &&
          payload.source.sourceRev < syncEngineRef.current.getSourceRev()
        ) {
          return;
        }
        if (payload.hostEpoch === s.hostEpoch && s.source.mode !== 'none' && peerId !== s.hostId) return;
        if (payload.hostEpoch === s.hostEpoch && payload.source.sourceRev === s.source.sourceRev &&
            peerId === s.hostId && s.source.mode !== 'none') return;
        if (payload.source.sourceRev !== s.source.sourceRev || payload.source.mode !== s.source.mode) {
          s.setLocalFile(null, null, null);
          pausedByPartnerBufferRef.current = false;
        }
        syncEngineRef.current.resetForSource(payload.source.sourceRev, payload.hostEpoch);
        s.setHostEpoch(payload.hostEpoch);
        s.setHostId(payload.hostId);
        s.setSource(payload.source);
        if (payload.source.mode !== 'local-stream' || s.source.mode !== 'none') setRemoteMovieStream(null);
        s.pushToast(
          'info',
          'Media source updated',
          payload.source.title ?? payload.source.mode
        );
      },
      onStateRequest: (_payload, peerId) => {
        sendCurrentStateToPeer(peerId);
      },
      onPresence: (payload, peerId) => {
        const s = useRoomStore.getState();
        s.upsertPeer(peerId, {
          name: payload.name,
          joinedAt: payload.joinedAt,
          isReady: payload.isReady,
          isBuffering: payload.isBuffering,
          isMicOn: payload.isMicOn,
          hasLocalFile: payload.hasLocalFile,
          fingerprint: payload.fingerprint,
        });

        if (peerId === s.hostId && payload.hostEpoch > syncEngineRef.current.getHostEpoch()) {
          syncEngineRef.current.setHostEpoch(payload.hostEpoch);
          s.setHostEpoch(payload.hostEpoch);
        }

        // Determine deterministic initial host when first peer joins with earlier timestamp
        if (
          s.source.mode === 'none' &&
          payload.hostEpoch === s.hostEpoch &&
          (payload.joinedAt < s.localJoinedAt || (payload.joinedAt === s.localJoinedAt && peerId < s.localPeerId))
        ) {
          s.setHostId(peerId);
        }

        // Compare fingerprints in 4K local-sync mode
        if (
          s.source.mode === 'local-sync' &&
          s.localFingerprint &&
          payload.fingerprint
        ) {
          const cmp = compareFingerprints(s.localFingerprint, payload.fingerprint);
          s.setFingerprintWarning(cmp.matches ? null : (cmp.reason ?? null));
        }

        // Auto-pause if partner buffers (when enabled and we are host)
        if (
          s.hostId === s.localPeerId &&
          s.autoPauseOnPartnerBuffer &&
          adapterRef.current
        ) {
          if (s.source.mode !== 'local-stream' && payload.isBuffering && !adapterRef.current.isPaused()) {
            pausedByPartnerBufferRef.current = true;
            syncEngineRef.current.recordPendingLocalCommand(
              'pause',
              adapterRef.current.getCurrentTime()
            );
            adapterRef.current.pause();
            const syncPayload = syncEngineRef.current.buildOutgoingPayload(
              'buffering',
              s.localPeerId,
              adapterRef.current,
              { isPlaying: false }
            );
            client.sendSync(syncPayload);
            s.setSyncTelemetry('buffering');
          } else if (!payload.isBuffering && pausedByPartnerBufferRef.current) {
            pausedByPartnerBufferRef.current = false;
            syncEngineRef.current.recordPendingLocalCommand(
              'play',
              adapterRef.current.getCurrentTime()
            );
            void adapterRef.current.play();
            const syncPayload = syncEngineRef.current.buildOutgoingPayload(
              'play',
              s.localPeerId,
              adapterRef.current,
              { isPlaying: true }
            );
            client.sendSync(syncPayload);
            s.setSyncTelemetry('synced');
          }
        }
      },
      onChat: (payload, peerId) => {
        useRoomStore.getState().addMessage({
          id: payload.id,
          senderId: peerId,
          senderName: payload.senderName,
          text: payload.text,
          sentAt: payload.sentAt,
        });
      },
      onReaction: (payload, peerId) => {
        useRoomStore
          .getState()
          .addReaction(payload.emoji, peerId, payload.senderName, payload.id);
      },
      onMovieStream: (stream, peerId) => {
        const s = useRoomStore.getState();
        if (s.source.mode !== 'none' && (s.source.mode !== 'local-stream' || (s.hostId && s.hostId !== peerId))) return;
        setRemoteMovieStream(stream);
        useRoomStore.getState().setHostDisconnectedNotice(null);
      },
      onVoiceStream: (stream, peerId) => {
        attachRemoteVoice(peerId, stream);
      },
      onConnectionStatus: (status, detail) => {
        if (clientRef.current !== client) return;
        const s = useRoomStore.getState();
        s.setConnectionStatus(status, detail ?? null);
        if (status === 'failed' && detail) {
          s.pushToast('error', 'P2P Connection Failed', detail);
        }
      },
      onPeerRtt: (peerId, rttMs) => {
        useRoomStore.getState().setPeerRtt(peerId, rttMs);
      },
      onStreamStats: (stats) => {
        useRoomStore.getState().setStreamStats(stats);
      },
    });

    clientRef.current = client;
    store.enterRoom(credentials, client.localPeerId, displayName);
    // Chat is part of the default portrait experience, not an overlay.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px) and (orientation: portrait)').matches) {
      useRoomStore.getState().setChatOpen(true);
    }
    void client.connect(credentials, expectsPartner);

    return () => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      cleanupAllVoice();
      void client.destroy();
      clientRef.current = null;
      useRoomStore.getState().resetRoom();
    };
  }, [
    attachRemoteVoice,
    broadcastPresence,
    cleanupAllVoice,
    credentials,
    displayName,
    expectsPartner,
    removeRemoteVoice,
    sendCurrentStateToPeer,
  ]);

  // Host Heartbeat Loop (every 2s while media is loaded)
  useEffect(() => {
    if (heartbeatRef.current !== null) {
      window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }

    if (!isHost || source.mode === 'none') return;

    heartbeatRef.current = window.setInterval(() => {
      const adapter = adapterRef.current;
      const client = clientRef.current;
      const s = useRoomStore.getState();
      if (!adapter || !client || s.hostId !== s.localPeerId) return;

      const payload = syncEngineRef.current.buildOutgoingPayload(
        'heartbeat',
        s.localPeerId,
        adapter
      );
      client.sendSync(payload);
    }, HEARTBEAT_INTERVAL_MS);

    return () => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
    };
  }, [isHost, source.mode]);

  // Visibility / Device Sleep / Network Reconnect Resync
  useVisibilitySync({
    enabled: source.mode !== 'none',
    onRequestResync: () => {
      const client = clientRef.current;
      const s = useRoomStore.getState();
      if (!client || s.hostId === s.localPeerId) return;
      client.sendStateRequest({
        requesterId: s.localPeerId,
        sentAt: Date.now(),
      });
    },
  });

  // Track Fullscreen API state
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement) || viewportFullscreen;
      setIsFullscreen(active);
      if (!active && chatBeforeCinema.current !== null) {
        useRoomStore.getState().setChatOpen(chatBeforeCinema.current);
        chatBeforeCinema.current = null;
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [setIsFullscreen, viewportFullscreen]);

  // Native mobile fullscreen unlocks the Screen Orientation API on supporting browsers.
  // Keep desktop windows and inline playback untouched, and release the lock on exit.
  useEffect(() => {
    const shell = fullscreenShellRef.current;
    if (!isFullscreen || !mobileCinema || !shell ||
        (!viewportFullscreen && document.fullscreenElement !== shell)) return;

    const orientation = window.screen.orientation as (ScreenOrientation & {
      lock?: (value: 'landscape') => Promise<void>;
      unlock?: () => void;
    }) | undefined;
    if (typeof orientation?.lock !== 'function') return;

    // Some mobile browsers reject orientation locking, particularly in viewport-only
    // fullscreen. CSS supplies a sideways cinema in portrait until native rotation occurs.
    try {
      void orientation.lock('landscape').catch(() => {});
    } catch { /* Unsupported or restricted by the browser. */ }

    return () => {
      try { orientation.unlock?.(); } catch { /* Fullscreen may already have released it. */ }
    };
  }, [isFullscreen, mobileCinema, viewportFullscreen]);

  // iOS and Android keyboards can shrink the visual viewport independently of
  // the layout viewport. Keep the composer in the visible area without zoom hacks.
  useEffect(() => {
    const viewport = window.visualViewport;
    const container = stageContainerRef.current;
    if (!viewport || !container) return;
    let animation = 0;
    const update = () => {
      if (Math.abs(viewport.scale - 1) > 0.02) return;
      container.style.setProperty('--pw-viewport-height', `${Math.round(viewport.height)}px`);
      if (typingInChat) {
        window.cancelAnimationFrame(animation);
        animation = window.requestAnimationFrame(() => {
          const focused = document.activeElement;
          if (focused instanceof HTMLElement && container.contains(focused)) focused.scrollIntoView({ block: 'nearest' });
        });
      }
    };
    update();
    viewport.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      viewport.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.cancelAnimationFrame(animation);
      container.style.removeProperty('--pw-viewport-height');
    };
  }, [typingInChat]);

  const handleAdapterReady = useCallback((adapter: PlayerAdapter | null) => {
    adapterRef.current = adapter;
    const s = useRoomStore.getState();
    if (adapter && s.hostId && s.hostId !== s.localPeerId) {
      clientRef.current?.sendStateRequest({ requesterId: s.localPeerId, sentAt: Date.now() }, s.hostId);
    }
  }, []);

  const handleLocalStreamCaptured = useCallback((stream: MediaStream | null) => {
    clientRef.current?.publishMovieStream(stream);
  }, []);

  const handlePlayerEvent = useCallback(
    (type: 'play' | 'pause' | 'seek' | 'buffering' | 'buffered', currentTime: number) => {
      const s = useRoomStore.getState();
      const client = clientRef.current;
      const adapter = adapterRef.current;
      if (!client || !adapter) return;

      if (type === 'buffering') {
        if (!s.localBuffering) {
          s.setLocalBuffering(true);
          broadcastPresence();
        }
        return;
      }

      if (type === 'buffered') {
        if (s.localBuffering) {
          s.setLocalBuffering(false);
          broadcastPresence();
        }
        return;
      }

      if (s.localBuffering && type === 'play') {
        s.setLocalBuffering(false);
        broadcastPresence();
      }

      if (syncEngineRef.current.shouldSuppressPlayerEvent(type, currentTime)) {
        return;
      }

      if (s.hostId === s.localPeerId) {
        const payload = syncEngineRef.current.buildOutgoingPayload(
          type,
          s.localPeerId,
          adapter,
          {
            time: currentTime,
            isPlaying:
              type === 'play' ? true : type === 'pause' ? false : !adapter.isPaused(),
          }
        );
        client.sendSync(payload);
      }
    },
    [broadcastPresence]
  );

  const handleTogglePlay = useCallback(() => {
    const adapter = adapterRef.current;
    const client = clientRef.current;
    const s = useRoomStore.getState();
    if (!adapter || !client || s.source.mode === 'none') return;
    if (!canControlPlayback) return;

    const nowTime = adapter.getCurrentTime();
    const shouldPlay = adapter.isPaused();
    pausedByPartnerBufferRef.current = false;

    if (shouldPlay) {
      s.setReadyGateDismissed(true);
      syncEngineRef.current.recordPendingLocalCommand('play', nowTime);
      void Promise.resolve(adapter.play()).catch(() => {
        s.setAutoplayBlocked(true);
      });
    } else {
      syncEngineRef.current.recordPendingLocalCommand('pause', nowTime);
      adapter.pause();
    }

    const payload = syncEngineRef.current.buildOutgoingPayload(
      shouldPlay ? 'play' : 'pause',
      s.localPeerId,
      adapter,
      { time: nowTime, isPlaying: shouldPlay }
    );
    client.sendSync(payload);
    s.setPlaybackState({ isPlaying: shouldPlay });
  }, [canControlPlayback]);

  const handleSeek = useCallback(
    (targetTime: number) => {
      const adapter = adapterRef.current;
      const client = clientRef.current;
      const s = useRoomStore.getState();
      if (!adapter || !client || !canControlPlayback) return;

      const clamped = Math.max(0, Math.min(targetTime, adapter.getDuration() || targetTime));
      syncEngineRef.current.recordPendingLocalCommand('seek', clamped);
      adapter.seekTo(clamped);
      s.setPlaybackState({ currentTime: clamped });

      const payload = syncEngineRef.current.buildOutgoingPayload(
        'seek',
        s.localPeerId,
        adapter,
        { time: clamped }
      );
      client.sendSync(payload);
    },
    [canControlPlayback]
  );

  const handleSeekDelta = useCallback(
    (delta: number) => {
      const adapter = adapterRef.current;
      if (!adapter) return;
      handleSeek(adapter.getCurrentTime() + delta);
    },
    [handleSeek]
  );

  const handleToggleFullscreen = useCallback(() => {
    const container = fullscreenShellRef.current;
    if (!container) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }

    if (viewportFullscreen) {
      setViewportFullscreen(false);
      setIsFullscreen(false);
      if (chatBeforeCinema.current !== null) {
        useRoomStore.getState().setChatOpen(chatBeforeCinema.current);
        chatBeforeCinema.current = null;
      }
      return;
    }

    // Phones can report a fine primary pointer in desktop-site mode. Recognize
    // narrow touch screens as well as coarse-pointer phones and touch tablets.
    const shortEdge = Math.min(window.screen.width, window.screen.height);
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    setMobileCinema(shortEdge <= 1024 && (coarsePointer ||
      (navigator.maxTouchPoints > 0 && shortEdge <= 600)));

    // Fullscreen should start distraction-free. Restore the prior chat layout on exit.
    chatBeforeCinema.current = useRoomStore.getState().chatOpen;
    useRoomStore.getState().setChatOpen(false);
    if (typeof container.requestFullscreen === 'function') {
      void container.requestFullscreen().catch(() => {
        setViewportFullscreen(true);
        setIsFullscreen(true);
      });
    } else {
      setViewportFullscreen(true);
      setIsFullscreen(true);
    }
  }, [setIsFullscreen, viewportFullscreen]);

  const handleSelectYouTube = useCallback(
    (videoId: string) => {
      const s = useRoomStore.getState();
      const client = clientRef.current;
      if (!client) return;

      const nextEpoch =
        s.hostId !== s.localPeerId
          ? syncEngineRef.current.bumpHostEpoch()
          : syncEngineRef.current.getHostEpoch();
      const nextRev = syncEngineRef.current.getSourceRev() + 1;
      const nextSource: MediaSource = {
        mode: 'youtube',
        sourceRev: nextRev,
        videoId,
        title: `YouTube (${videoId})`,
      };

      syncEngineRef.current.resetForSource(nextRev, nextEpoch);
      client.publishMovieStream(null);
      s.setLocalFile(null, null, null);
      s.setHostEpoch(nextEpoch);
      s.setHostId(s.localPeerId);
      s.setSource(nextSource);

      client.sendSourceChange({
        source: nextSource,
        hostId: s.localPeerId,
        hostEpoch: nextEpoch,
        sentAt: Date.now(),
      });
      broadcastPresence();
    },
    [broadcastPresence]
  );

  const handleSelectLocalStream = useCallback(
    async (file: File) => {
      const s = useRoomStore.getState();
      const client = clientRef.current;
      if (!client) return;

      const duration = await probeVideoDuration(file);
      if (clientRef.current !== client) return;
      const url = URL.createObjectURL(file);
      const nextEpoch =
        s.hostId !== s.localPeerId
          ? syncEngineRef.current.bumpHostEpoch()
          : syncEngineRef.current.getHostEpoch();
      const nextRev = syncEngineRef.current.getSourceRev() + 1;
      const nextSource: MediaSource = {
        mode: 'local-stream',
        sourceRev: nextRev,
        title: file.name,
        duration,
      };

      syncEngineRef.current.resetForSource(nextRev, nextEpoch);
      s.setLocalFile(url, file.name, null);
      s.setHostEpoch(nextEpoch);
      s.setHostId(s.localPeerId);
      s.setSource(nextSource);

      if (file.name.toLowerCase().endsWith('.mkv')) {
        s.pushToast(
          'warning',
          'MKV audio compatibility notice',
          'Some browsers cannot decode AC3/DTS audio tracks inside .mkv files. Use MP4/WebM (AAC/Opus) if audio is silent.'
        );
      }

      client.sendSourceChange({
        source: nextSource,
        hostId: s.localPeerId,
        hostEpoch: nextEpoch,
        sentAt: Date.now(),
      });
      broadcastPresence();
    },
    [broadcastPresence]
  );

  const handleSelectLocalSync = useCallback(
    async (file: File) => {
      const s = useRoomStore.getState();
      const client = clientRef.current;
      if (!client) return;

      const duration = await probeVideoDuration(file);
      const fingerprint = await computeFileFingerprint(file, duration);
      if (clientRef.current !== client) return;
      const url = URL.createObjectURL(file);

      s.setLocalFile(url, file.name, fingerprint);

      if (fingerprint.isMkv) {
        s.pushToast(
          'warning',
          'MKV audio compatibility notice',
          'Browsers often lack AC3/DTS audio codecs for .mkv files. If audio is silent, remux to MP4 (AAC).'
        );
      }

      if (s.source.mode === 'local-sync' && s.hostId !== s.localPeerId) {
        const hostFp =
          s.source.fingerprint ??
          (s.hostId ? s.peers[s.hostId]?.fingerprint ?? null : null);
        if (hostFp) {
          const cmp = compareFingerprints(hostFp, fingerprint);
          s.setFingerprintWarning(cmp.matches ? null : (cmp.reason ?? null));
        }
        broadcastPresence();
        client.sendStateRequest({
          requesterId: s.localPeerId,
          sentAt: Date.now(),
        });
        return;
      }

      const nextEpoch =
        s.hostId !== s.localPeerId
          ? syncEngineRef.current.bumpHostEpoch()
          : syncEngineRef.current.getHostEpoch();
      const nextRev = syncEngineRef.current.getSourceRev() + 1;
      const nextSource: MediaSource = {
        mode: 'local-sync',
        sourceRev: nextRev,
        title: file.name,
        fingerprint,
      };

      syncEngineRef.current.resetForSource(nextRev, nextEpoch);
      client.publishMovieStream(null);
      s.setHostEpoch(nextEpoch);
      s.setHostId(s.localPeerId);
      s.setSource(nextSource);

      client.sendSourceChange({
        source: nextSource,
        hostId: s.localPeerId,
        hostEpoch: nextEpoch,
        sentAt: Date.now(),
      });
      broadcastPresence();
    },
    [broadcastPresence]
  );

  const handleToggleReady = useCallback(() => {
    const s = useRoomStore.getState();
    s.setLocalReady(!s.localReady);
    broadcastPresence();
  }, [broadcastPresence]);

  const handleStartNow = useCallback(() => {
    useRoomStore.getState().setReadyGateDismissed(true);
    handleTogglePlay();
  }, [handleTogglePlay]);

  const handleSendMessage = useCallback((text: string) => {
    const s = useRoomStore.getState();
    const client = clientRef.current;
    if (!client) return;
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderName: s.localName,
      text,
      sentAt: Date.now(),
    };
    s.addMessage({ ...msg, senderId: s.localPeerId });
    client.sendChat(msg);
  }, []);

  const handleSendReaction = useCallback((emoji: ReactionEmoji) => {
    const s = useRoomStore.getState();
    const client = clientRef.current;
    if (!client) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    s.addReaction(emoji, s.localPeerId, s.localName, id);
    client.sendReaction({
      id,
      emoji,
      senderName: s.localName,
      sentAt: Date.now(),
    });
  }, []);

  const handleUnlockAutoplay = useCallback(() => {
    const s = useRoomStore.getState();
    s.setAutoplayBlocked(false);
    if (adapterRef.current) {
      void Promise.resolve(adapterRef.current.play()).catch(() => {});
    }
    clientRef.current?.sendStateRequest({
      requesterId: s.localPeerId,
      sentAt: Date.now(),
    });
  }, []);

  useKeyboardShortcuts({
    enabled: !sourceModalOpen,
    onTogglePlay: handleTogglePlay,
    onSeekDelta: handleSeekDelta,
    onToggleFullscreen: handleToggleFullscreen,
    onToggleMute: () => {
      const s = useRoomStore.getState();
      s.setMovieMuted(!s.movieMuted);
    },
    onToggleChat: () => {
      const s = useRoomStore.getState();
      s.setChatOpen(!s.chatOpen);
    },
  });

  const sourceLabel = source.mode === 'youtube' ? 'YouTube' : source.mode === 'local-stream' ? 'P2P Stream' : source.mode === 'local-sync' ? '4K Sync' : 'Choose source';
  const mediaTitle = source.mode === 'none' ? 'Private room' : source.mode === 'youtube' && (!source.title || /^YouTube \(/.test(source.title)) ? 'YouTube video' : source.title || sourceLabel;
  const mediaActions = (
    <>
      <button type="button" className="pw-source-button" aria-label="Select or switch media source" onClick={() => setSourceModalOpen(true)}>{sourceLabel}<ChevronDown size={16} /></button>
      <button type="button" className={`pw-icon-button pw-chat-toggle ${chatOpen ? 'is-active' : ''}`} onClick={() => setChatOpen(!chatOpen)} aria-pressed={chatOpen} aria-label="Toggle chat" title="Toggle chat (C)">
        <MessageSquare size={21} />
        {!chatOpen && unreadChatCount > 0 && <span className="pw-unread">{unreadChatCount > 9 ? '9+' : unreadChatCount}</span>}
      </button>
    </>
  );

  return (
    <div ref={fullscreenShellRef} className={`pw-fullscreen-shell ${viewportFullscreen ? 'viewport-fullscreen' : ''}`}>
      <div ref={stageContainerRef} className={`pw-room ${isFullscreen ? 'pw-cinema' : ''} ${isFullscreen && mobileCinema ? 'pw-mobile-cinema' : ''}`}>
      <TopBar
        visible={controlsVisible || connectionStatus !== 'connected'}
        isHost={isHost}
        onLeave={onExit}
        onRetryRelay={() => clientRef.current?.retryWithRelay()}
        onRetryDirect={() => clientRef.current?.retryDirect()}
        onToggleReady={handleToggleReady}
        onHoverChange={setHoveringControls}
      />

      <main className={`pw-room-main ${chatOpen ? 'pw-has-chat' : ''}`}>
        <section className="pw-watch" aria-label="Watch together">
          <div className="pw-stage">
            <VideoStage
              isHost={isHost}
              remoteMovieStream={remoteMovieStream}
              hideCursor={hideCursor}
              onAdapterReady={handleAdapterReady}
              onLocalStreamCaptured={handleLocalStreamCaptured}
              onPlayerEvent={handlePlayerEvent}
              onOpenSourceModal={() => setSourceModalOpen(true)}
            />
            {/* A cross-origin YouTube iframe cannot forward pointer events. */}
            <CinemaWakeLayer active={source.mode === 'youtube' && hideCursor} onReveal={registerActivity} />
            <ReactionOverlay />
            <AutoplayOverlay visible={autoplayBlocked} onUnlock={handleUnlockAutoplay} />
          </div>

          <div className="pw-ready-region">
            <ReadyBanner isHost={isHost} onToggleReady={handleToggleReady} onStartNow={handleStartNow} />
          </div>

          <ControlBar
            visible={controlsVisible}
            cinemaActions={isFullscreen ? mediaActions : undefined}
            canControlPlayback={canControlPlayback}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onSeekDelta={handleSeekDelta}
            onToggleMic={() => void toggleMic()}
            onToggleFullscreen={handleToggleFullscreen}
            onHoverChange={setHoveringControls}
          />

          {!isFullscreen && <div className={`pw-media-details ${controlsVisible ? '' : 'pw-controls-hidden'}`}>
            <h1 title={mediaTitle}>{mediaTitle}</h1>
            <div className="pw-media-actions">{mediaActions}</div>
          </div>}
        </section>

        <FloatingChat
          onSendMessage={handleSendMessage}
          onSendReaction={handleSendReaction}
          onHoverChange={setHoveringControls}
          onTypingChange={setTypingInChat}
        />
      </main>

      <SourceModal
        open={sourceModalOpen}
        isHost={isHost}
        currentMode={source.mode}
        onClose={() => setSourceModalOpen(false)}
        onSelectYouTube={handleSelectYouTube}
        onSelectLocalStream={(file) => void handleSelectLocalStream(file)}
        onSelectLocalSync={(file) => void handleSelectLocalSync(file)}
      />
      </div>
    </div>
  );
}
