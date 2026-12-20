import { useEffect } from 'react';
import { useRoomStore } from '../store/useRoomStore';

const REACTION_TTL_MS = 2500;

export function ReactionOverlay() {
  const reactions = useRoomStore((s) => s.reactions);
  const removeReaction = useRoomStore((s) => s.removeReaction);

  useEffect(() => {
    if (reactions.length === 0) return;
    const timers = reactions.map((r) => {
      const remaining = Math.max(200, REACTION_TTL_MS - (Date.now() - r.createdAt));
      return window.setTimeout(() => removeReaction(r.id), remaining);
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [reactions, removeReaction]);

  if (reactions.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
      aria-hidden="true"
    >
      {reactions.map((reaction) => (
        <div
          key={reaction.id}
          style={{ left: `${reaction.xPercent}%` }}
          className="animate-reaction-float absolute bottom-24 flex -translate-x-1/2 flex-col items-center gap-1"
        >
          <span className="text-3xl drop-shadow-[0_6px_14px_rgba(0,0,0,0.75)] sm:text-4xl">
            {reaction.emoji}
          </span>
          <span className="rounded-full bg-[#0C0C0E]/80 px-2 py-0.5 text-[10px] font-medium text-[#F4F4F6] backdrop-blur-md">
            {reaction.senderName}
          </span>
        </div>
      ))}
    </div>
  );
}
