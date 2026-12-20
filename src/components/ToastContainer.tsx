import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';

const TOAST_DURATION_MS = 5000;

export function ToastContainer() {
  const toasts = useRoomStore((s) => s.toasts);
  const dismissToast = useRoomStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((toast) => {
      const remaining = Math.max(400, TOAST_DURATION_MS - (Date.now() - toast.createdAt));
      return window.setTimeout(() => dismissToast(toast.id), remaining);
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [dismissToast, toasts]);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-3 top-20 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2 sm:right-5"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const icon =
          toast.level === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
          ) : toast.level === 'warning' ? (
            <TriangleAlert className="h-4 w-4 shrink-0 text-[#F59E0B]" />
          ) : toast.level === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-[#F4F4F6]" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-white/10 bg-[#0C0C0E]/90 px-3.5 py-3 text-sm text-[#F4F4F6] shadow-2xl shadow-black/70 backdrop-blur-xl"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-snug">{toast.title}</p>
              {toast.detail && (
                <p className="mt-1 text-xs leading-relaxed text-[#8E8E98]">
                  {toast.detail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#8E8E98] transition hover:bg-white/10 hover:text-[#F4F4F6]"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
