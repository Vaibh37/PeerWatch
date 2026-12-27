import { useEffect, useRef, useState } from 'react';
import { HardDrive, Radio, TriangleAlert, X, Youtube } from 'lucide-react';
import { usesAndroidCanvasCapture } from '../lib/movieCapture';
import { supportsLocalCaptureStream } from '../lib/fileFingerprint';
import { parseYouTubeVideoId } from '../lib/youtubeApi';

interface SourceModalProps {
  open: boolean;
  isHost: boolean;
  currentMode: 'none' | 'youtube' | 'local-stream' | 'local-sync';
  onClose: () => void;
  onSelectYouTube: (videoId: string) => void;
  onSelectLocalStream: (file: File) => void;
  onSelectLocalSync: (file: File) => void;
}

type TabKey = 'youtube' | 'local-stream' | 'local-sync';

export function SourceModal({
  open,
  isHost,
  currentMode,
  onClose,
  onSelectYouTube,
  onSelectLocalStream,
  onSelectLocalSync,
}: SourceModalProps) {
  const [activeTab, setActiveTab] = useState<TabKey>(
    currentMode === 'local-sync' ? 'local-sync' : 'youtube'
  );
  const [ytInput, setYtInput] = useState('');
  const [ytError, setYtError] = useState<string | null>(null);
  const streamInputRef = useRef<HTMLInputElement | null>(null);
  const syncInputRef = useRef<HTMLInputElement | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([type="file"]), [tabindex="0"]') ?? []);
    focusables()[0]?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); }
      if (event.key !== 'Tab') return;
      const elements = focusables();
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('keydown', keyboard);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    if (open && currentMode !== 'none') setActiveTab(currentMode);
  }, [open, currentMode]);

  if (!open) return null;

  const canCaptureStream = supportsLocalCaptureStream();

  const handleYouTubeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = parseYouTubeVideoId(ytInput);
    if (!id) {
      setYtError('Paste a valid YouTube URL (watch, youtu.be, shorts, embed) or 11-char video ID.');
      return;
    }
    setYtError(null);
    onSelectYouTube(id);
    setYtInput('');
    onClose();
  };

  return (
    <div
      className="pw-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Choose video source"
    >
      <div ref={dialogRef} className="pw-source-dialog">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 className="pw-dialog-title">
              {isHost ? 'Choose a video' : 'Choose or switch video'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pw-icon-button pw-dialog-close"
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>

        <div className="pw-source-tabs mt-4 grid grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab('youtube')}
            aria-pressed={activeTab === 'youtube'}
            className="pw-source-tab"
          >
            <Youtube className="h-4 w-4" />
            <span>YouTube</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('local-stream')}
            aria-pressed={activeTab === 'local-stream'}
            className="pw-source-tab"
          >
            <Radio className="h-4 w-4" />
            <span>P2P Stream</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('local-sync')}
            aria-pressed={activeTab === 'local-sync'}
            className="pw-source-tab"
          >
            <HardDrive className="h-4 w-4" />
            <span>4K Sync</span>
          </button>
        </div>

        <div className="mt-5">
          {activeTab === 'youtube' && (
            <form onSubmit={handleYouTubeSubmit} className="space-y-3">
              <p className="text-xs leading-relaxed text-[#8E8E98]">
                Paste a YouTube link to watch together in sync.
              </p>
              <input
                type="text"
                value={ytInput}
                onChange={(e) => {
                  setYtInput(e.target.value);
                  if (ytError) setYtError(null);
                }}
                aria-label="YouTube link or video ID"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="url"
                placeholder="Paste a YouTube link or video ID"
                className="pw-dialog-input"
              />
              {ytError && <p role="alert" className="text-xs text-[#EF4444]">{ytError}</p>}
              <button
                type="submit"
                disabled={!ytInput.trim()}
                className="pw-primary-button w-full"
              >
                Load YouTube Video
              </button>
            </form>
          )}

          {activeTab === 'local-stream' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#8E8E98]">
                Share a video from your device. Quality adapts to your connection.
                {usesAndroidCanvasCapture() && <span className="mt-1.5 block text-[#F4F4F6]">Android compatible mode: up to 720p at 24 fps to avoid black streams. Keep Chrome in the foreground.</span>}
              </p>
              {!canCaptureStream ? (
                <div className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3.5 text-xs text-[#F59E0B]">
                  <div className="flex items-start gap-2">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Direct P2P streaming is not supported in this browser</p>
                      <p className="mt-1 text-[#F4F4F6]/80">
                        This browser does not expose <code className="font-mono">video.captureStream()</code> (common on iOS Safari). Use <strong>4K Sync</strong> mode instead so both devices play their local copy with zero video bandwidth.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('local-sync')}
                        className="pw-primary-button pw-button-compact mt-2.5"
                      >
                        Switch to 4K Sync
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <input
                    ref={streamInputRef}
                    type="file"
                    accept="video/*,.mkv,.mp4,.webm,.mov"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onSelectLocalStream(file);
                        onClose();
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => streamInputRef.current?.click()}
                    className="pw-primary-button w-full"
                  >
                    Choose Local Video to Stream
                  </button>
                </>
              )}
            </div>
          )}

          {activeTab === 'local-sync' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#8E8E98]">
                Use matching video files on both devices to watch in original quality, without streaming the video.
              </p>
              <input
                ref={syncInputRef}
                type="file"
                accept="video/*,.mkv,.mp4,.webm,.mov"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onSelectLocalSync(file);
                    onClose();
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => syncInputRef.current?.click()}
                className="pw-primary-button w-full"
              >
                Open Local Video File (4K Sync)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
