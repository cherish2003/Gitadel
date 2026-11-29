import type { CSSProperties, ReactNode } from 'react';

export interface HudWindowProps {
  id: string;
  title: string;
  hint?: string;
  icon?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  accent?: string;
  expanded?: boolean;
  onToggle?: () => void;
  footer?: ReactNode;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/** Floating, collapsible HUD window: accent tick, letter-spaced title, dotted leader, pixel corner brackets. */
export function HudWindow({ id, title, hint, icon, meta, actions, accent, expanded = true, onToggle, footer, className, style, children }: HudWindowProps) {
  const bodyId = `${id}-body`;
  return (
    <section
      data-testid={id}
      data-expanded={expanded}
      className={`hud-window ${className ?? ''}`}
      style={{ ...(accent ? ({ '--hud-accent': accent } as CSSProperties) : {}), ...style }}
    >
      <span aria-hidden="true" className="hud-window__frame" />
      <header className="hud-window__bar">
        {icon ?? <span aria-hidden="true" className="hud-window__tick" />}
        <h2 className="hud-window__title">{title}</h2>
        {hint ? <span className="hud-window__hint">{hint}</span> : null}
        <span aria-hidden="true" className="hud-window__leader" />
        {meta}
        {actions}
        {onToggle ? (
          <button
            type="button"
            className="hud-icon-btn"
            aria-expanded={expanded}
            aria-controls={bodyId}
            aria-label={expanded ? `Collapse ${title}` : `Expand ${title}`}
            title={expanded ? 'Collapse' : 'Expand'}
            onClick={onToggle}
          >
            <span className="hud-window__chev" aria-hidden="true">
              ▾
            </span>
          </button>
        ) : null}
      </header>
      {children ? (
        <div id={bodyId} className="hud-window__reveal" inert={!expanded}>
          <div>
            <div className="hud-window__body">{children}</div>
          </div>
        </div>
      ) : null}
      {footer ? <footer className="hud-window__footer">{footer}</footer> : null}
    </section>
  );
}

export function HudMeter({ label, readout, value, tone, segments = 24 }: { label: string; readout: string; value: number; tone?: string; segments?: number }) {
  const filled = Math.round(Math.max(0, Math.min(1, value)) * segments);
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div className="hud-label hud-row hud-row--between">
        <span>{label}</span>
        <span>{readout}</span>
      </div>
      <div
        className="hud-meter"
        role="meter"
        aria-label={label}
        aria-valuenow={Math.round(value * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        style={tone ? ({ '--meter': tone } as CSSProperties) : undefined}
      >
        {Array.from({ length: segments }, (_, i) => (
          <span key={i} className="hud-meter__cell" data-on={i < filled} />
        ))}
      </div>
    </div>
  );
}

export function Blocks({ value, segments = 24 }: { value: number; segments?: number }) {
  const on = Math.round(Math.max(0, Math.min(1, value)) * segments);
  return (
    <div className="blocks" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} data-on={i < on} />
      ))}
    </div>
  );
}
