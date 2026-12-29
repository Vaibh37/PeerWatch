import { useEffect, useRef, useState } from 'react';
import { Send, X, Heart, Flame, Popcorn, Hand } from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';
import type { ReactionEmoji } from '../types';

const REACTIONS = [
  { emoji: '❤️', icon: Heart },
  { emoji: '🔥', icon: Flame },
  { emoji: '🍿', icon: Popcorn },
  { emoji: '👏', icon: Hand },
] as const;

interface FloatingChatProps {
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  onHoverChange: (hovering: boolean) => void;
  onTypingChange: (typing: boolean) => void;
}

function formatClock(ts: number): string {
  const value = new Date(ts);
  return Number.isFinite(value.getTime()) ? value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}
function initials(name: string): string {
  return Array.from(name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] ?? '').join('').toLocaleUpperCase()).slice(0, 2).join('') || '?';
}

export function FloatingChat({ onSendMessage, onSendReaction, onHoverChange, onTypingChange }: FloatingChatProps) {
  const chatOpen = useRoomStore((s) => s.chatOpen);
  const setChatOpen = useRoomStore((s) => s.setChatOpen);
  const messages = useRoomStore((s) => s.messages);
  const localPeerId = useRoomStore((s) => s.localPeerId);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const nearBottom = useRef(true);

  useEffect(() => {
    if (chatOpen && listRef.current && nearBottom.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [chatOpen, messages]);

  useEffect(() => {
    if (!chatOpen) { nearBottom.current = true; onTypingChange(false); }
  }, [chatOpen, onTypingChange]);

  if (!chatOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    nearBottom.current = true;
    onSendMessage(text);
    setDraft('');
  };

  return (
    <aside className="pw-chat" aria-label="Room chat" onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHoverChange(true); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHoverChange(false); }}>
      <div className="pw-chat-heading">
        <div><h2>Chat</h2><p>Messages are not saved</p></div>
        <button type="button" onClick={() => setChatOpen(false)} className="pw-icon-button" aria-label="Close chat"><X size={20} /></button>
      </div>
      <div ref={listRef} className="pw-chat-messages" role="log" aria-live="polite" aria-relevant="additions" onScroll={() => { const el = listRef.current; if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {messages.length === 0 ? <div className="pw-chat-empty"><p>No messages yet.</p></div> : messages.map((msg) => msg.system ? (
          <p key={msg.id} className="pw-system-message">{msg.text}</p>
        ) : (
          <div key={msg.id} className={`pw-message ${msg.senderId === localPeerId ? 'is-own' : ''}`}>
            <div className="pw-avatar" aria-hidden="true">{initials(msg.senderName)}</div>
            <div className="pw-message-body">
              <div className="pw-message-byline"><strong>{msg.senderId === localPeerId ? 'You' : msg.senderName}</strong><time>{formatClock(msg.sentAt)}</time></div>
              <p>{msg.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="pw-compose">
        <div className="pw-reactions" aria-label="Quick reactions">
          {REACTIONS.map(({ emoji, icon: Icon }) => <button key={emoji} type="button" onClick={() => onSendReaction(emoji)} className="pw-reaction-button" aria-label={`Send ${emoji} reaction`} title={`Send ${emoji} reaction`}><Icon size={21} /></button>)}
        </div>
        <form onSubmit={handleSubmit} className="pw-message-form">
          <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={() => onTypingChange(true)} onBlur={() => onTypingChange(false)} placeholder="Message..." aria-label="Message" maxLength={400} autoComplete="off" enterKeyHint="send" />
          <button type="submit" disabled={!draft.trim()} aria-label="Send message" className="pw-icon-button"><Send size={22} /></button>
        </form>
      </div>
    </aside>
  );
}
