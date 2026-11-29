import type { FileDetail } from '../../contract';
import { BADGE_INFO, type Floor, type Wing } from '../../interior/floors';
import { coverageColor } from '../../interior/palette';
import { fmtPct } from '../format';

const MAX_WINDOWS = 10;

/** Window strip of a floor: one window per chunk of lines, lit if any line ran, dark if none did, slate if unknown. */
function windows(f: Floor, coverage: FileDetail['coverage']): ('lit' | 'dark' | 'unknown')[] {
  const len = f.lines[1] - f.lines[0] + 1;
  const count = Math.max(2, Math.min(MAX_WINDOWS, Math.ceil(len / 6)));
  const out: ('lit' | 'dark' | 'unknown')[] = [];
  for (let w = 0; w < count; w++) {
    const a = f.lines[0] + Math.floor((w * len) / count);
    const b = f.lines[0] + Math.floor(((w + 1) * len) / count) - 1;
    let known = false;
    let lit = false;
    for (let l = a; l <= Math.max(a, b); l++) {
      const h = coverage?.[l - 1];
      if (h === null || h === undefined) continue;
      known = true;
      if (h > 0) lit = true;
    }
    out.push(!known ? 'unknown' : lit ? 'lit' : 'dark');
  }
  return out;
}

const floorHeight = (f: Floor) => Math.round(Math.max(24, Math.min(46, 14 + Math.sqrt(f.lines[1] - f.lines[0] + 1) * 3)));

/**
 * The building cut open: one floor per function, ground floor = first function in the file (as on the facade).
 * Classes and test suites are wings drawn as brackets. The selected floor is shown as tracks on the right.
 */
export function Cutaway({
  name,
  floors,
  wings,
  coverage,
  selected,
  onSelect,
  marks,
}: {
  name: string;
  floors: Floor[];
  wings: Wing[];
  coverage: FileDetail['coverage'];
  selected: string | null;
  onSelect: (symbolId: string) => void;
  /** Extra per-floor markers (Bug Hunt hint, accusations). */
  marks?: Map<string, string>;
}) {
  const wingOf = new Map<number, Wing>();
  for (const w of wings) for (let i = w.first; i <= w.last; i++) wingOf.set(i, w);
  return (
    <div className="cut" data-testid="cutaway">
      <div className="cut-roof" title={name}>
        <span>{name}</span>
      </div>
      <div className="cut-floors">
        {floors
          .map((f, i) => ({ f, i }))
          .reverse()
          .map(({ f, i }) => {
            const w = wingOf.get(i);
            const wingEdge = w ? (w.first === w.last ? 'solo' : i === w.last ? 'top' : i === w.first ? 'bottom' : 'mid') : undefined;
            return (
              <button
                key={f.symbolId}
                type="button"
                className="cut-floor"
                data-selected={f.symbolId === selected || undefined}
                data-wing={wingEdge}
                style={{ height: floorHeight(f) }}
                onClick={() => onSelect(f.symbolId)}
                title={`${f.name}\nlines ${f.lines[0]}–${f.lines[1]} · complexity ${f.complexity} · nesting ${f.maxNesting}${f.coverage !== null ? ` · ${fmtPct(f.coverage)} of lines ran` : ''}${f.badges.length ? `\n${f.badges.map((b) => BADGE_INFO[b].label).join(' · ')}` : ''}`}
                data-testid="cut-floor"
                data-symbol={f.symbolId}
              >
                <span className="cut-no">F{i + 1}</span>
                <span className="cut-win" aria-hidden="true">
                  {windows(f, coverage).map((s, k) => (
                    <i key={k} data-s={s} />
                  ))}
                </span>
                <span className="cut-name">
                  {w && (wingEdge === 'top' || wingEdge === 'solo') ? <em className="cut-wing">{w.name}</em> : null}
                  <b style={f.coverage !== null ? { color: coverageColor(f.coverage) } : undefined}>{f.short}</b>
                  {f.kind === 'test' ? <small> · test</small> : null}
                </span>
                <span className="cut-badges">
                  {marks?.get(f.symbolId) ? <span className="cut-mark">{marks.get(f.symbolId)}</span> : null}
                  {f.badges.map((b) => (
                    <span key={b} className="cut-badge" style={{ color: BADGE_INFO[b].color }} title={BADGE_INFO[b].label}>
                      {BADGE_INFO[b].icon}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
      </div>
      <div className="cut-ground" aria-hidden="true">
        <span className="cut-door" />
      </div>
    </div>
  );
}
