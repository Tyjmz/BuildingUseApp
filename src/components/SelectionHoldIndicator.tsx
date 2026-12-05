export const HOLD_SELECT_MS = 450;
export const HOLD_INDICATOR_DELAY_MS = 200;
export const HOLD_MOVEMENT_TOLERANCE_PX = 6;

export type HoldIndicator = { x: number; y: number; active: boolean };

export default function SelectionHoldIndicator({ indicator }: { indicator: HoldIndicator | null }) {
  return (
    <>
      {indicator && (
        <div
          className={`selection-hold-indicator${indicator.active ? ' is-active' : ''}`}
          style={{ left: indicator.x, top: indicator.y }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 40 40">
            <circle className="selection-hold-track" cx="20" cy="20" r="16" />
            <circle
              className="selection-hold-progress"
              cx="20" cy="20" r="16" pathLength="100"
              style={{ animationDuration: `${HOLD_SELECT_MS - HOLD_INDICATOR_DELAY_MS}ms` }}
            />
            {indicator.active && (
              <text className="selection-hold-label" x="20" y="20" textAnchor="middle" dominantBaseline="central">
                Drag
              </text>
            )}
          </svg>
        </div>
      )}
      <span className="selection-hold-status" role="status" aria-live="polite">
        {indicator?.active ? 'Selection active. Drag across furniture to select.' : ''}
      </span>
    </>
  );
}
