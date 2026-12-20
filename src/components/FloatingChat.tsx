import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';
import type { ReactionEmoji } from '../types';

const REACTIONS: ReactionEmoji[] = ['❤️', '🔥', '🍿', '👏'];

interface FloatingChatProps {
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  onHoverChange: (hovering: boolean) => void;
  onTypingChange: (typing: boolean) => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function FloatingChat({
  onSendMessage,
  onSendReaction,
  onHoverChange,
  onTypingChange,
}: FloatingChatProps) {
  const chatOpen = useRoomStore((s) => s.chatOpen);
  const setChatOpen = useRoomStore((s) => s.setChatOpen);
  const messages = useRoomStore((s) => s.messages);
  const localPeerId = useRoomStore((s) => s.localPeerId);

  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!chatOpen || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [chatOpen, messages]);

  if (!chatOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSendMessage(text);
    setDraft('');
  };

  return (
    <aside
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      className="fixed bottom-24 right-3 z-40 flex h-[min(62vh,460px)] w-[calc(100vw-1.5rem)] max-w-xs flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0C0C0E]/85 shadow-2xl shadow-black/75 backdrop-blur-xl sm:right-5 sm:w-80"
      aria-label="Room chat"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F4F4F6]">
            Chat
          </h2>
          <p className="text-[11px] text-[#8E8E98]">Memory-only · cleared on leave</p>
        </div>
        <button
          type="button"
          onClick={() => setChatOpen(false)}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#8E8E98] transition hover:bg-white/10 hover:text-[#F4F4F6]"
          aria-label="Close chat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        ref={listRef}
        className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3 text-sm"
      >
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#8E8E98]">
            No messages yet. Say hi or drop a reaction.
          </p>
        ) : (
          messages.map((msg) => {
            if (msg.system) {
              return (
                <div
                  key={msg.id}
                  className="text-center text-[11px] text-[#8E8E98]"
                >
                  {msg.text}
                </div>
              );
            }
            const mine = msg.senderId === localPeerId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-[#8E8E98]">
                  <span>{mine ? 'You' : msg.senderName}</span>
                  <span className="font-mono tabular-nums">{formatClock(msg.sentAt)}</span>
                </div>
                <div
                  className={`max-w-[85%] break-words rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                    mine
                      ? 'bg-white text-[#08080A]'
                      : 'border border-white/10 bg-[#111114] text-[#F4F4F6]'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-white/10 px-3 py-2">
        <div className="mb-2 flex items-center justify-between gap-1">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendReaction(emoji)}
              className="flex min-h-[36px] flex-1 items-center justify-center rounded-lg border border-white/5 bg-white/5 text-base transition hover:bg-white/15"
              aria-label={`Send ${emoji} reaction`}
            >
              {emoji}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => onTypingChange(true)}
            onBlur={() => onTypingChange(false)}
            placeholder="Message..."
            maxLength={400}
            className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#111114] px-3 text-xs text-[#F4F4F6] placeholder-[#8E8E98] outline-none focus:border-white/30"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white text-[#08080A] transition hover:bg-white/90 disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
