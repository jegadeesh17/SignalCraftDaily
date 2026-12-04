export interface MuteToggleProps {
  muted: boolean;
  onToggle: () => void;
}

/** Engraved sound toggle button in the header plate (AC-92). */
export function MuteToggle({ muted, onToggle }: MuteToggleProps) {
  return (
    <button
      type="button"
      className="plate-mute"
      aria-pressed={muted}
      aria-label="Mute sound"
      data-muted={muted || undefined}
      onClick={onToggle}
    >
      <svg
        viewBox="0 0 24 24"
        width={18}
        height={18}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M11 5L6 9H3v6h3l5 4V5z" />
        {muted ? (
          <path d="M16 9l5 6m0-6l-5 6" />
        ) : (
          <>
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
          </>
        )}
      </svg>
    </button>
  );
}
