interface CinemaWakeLayerProps {
  active: boolean;
  onReveal: () => void;
}

/** Catch the first pointer/touch over a hidden cross-origin player. Once the
 * cinema controls are visible, remove this layer so native YouTube UI works. */
export function CinemaWakeLayer({ active, onReveal }: CinemaWakeLayerProps) {
  if (!active) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="cinema-wake-layer"
      className="absolute inset-0 z-10 cursor-none"
      onPointerMove={onReveal}
      onPointerDown={onReveal}
      onTouchStart={onReveal}
    />
  );
}
