import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LineIssue } from '../../contract';
import { ISSUE_COLORS, RUN_COLORS, STATION_COLORS, STATION_LABELS, type RunState } from '../../interior/palette';
import { stationAtLine, type Station, type Track, type TrackLayout } from '../../interior/tracks';
import { fmtHits, highlight } from './highlight';

export const ROW_H = 18;
const LANE_W = 15;
const PAD_X = 10;
const OVERSCAN = 12;

/** Game layers drawn over the tracks. */
export interface TracksOverlay {
  /** A highlighted route: the failing test (Bug Hunt) or one test train (Defend). */
  route?: { stations: Set<string>; color: string; coveredLines?: ReadonlySet<number> };
  /** Symptom line supplied by the report's stack frame. */
  symptomLine?: number;
  /** 0..1 suspicion glow per station (Bug Hunt lens). */
  suspicion?: Map<string, number>;
  /** Stations crossed out (wrong accusations). */
  crossed?: Set<string>;
  /** The revealed bug: its station and line. */
  bug?: { node: string | null; line: number };
  /** Markers at the end of a code line (Defend goblins). */
  markers?: Map<number, ReactNode>;
  /** Per-line hit counts that override the file's coverage (Defend runs). */
  hits?: readonly (number | null)[];
}

export interface TracksCodeProps {
  layout: TrackLayout;
  source?: readonly string[];
  /** Per-line hit counts of the file (index = line - 1). */
  coverage?: readonly (number | null)[];
  issues?: readonly LineIssue[];
  selected?: string | null;
  focusLine?: number;
  onSelect?: (node: string | null, line: number) => void;
  overlay?: TracksOverlay;
  testId?: string;
}

const xOf = (lane: number) => PAD_X + lane * LANE_W;

function railPath(t: Track, y: (l: number) => number): string {
  const [l0, v0] = t.points[0];
  let d = `M${xOf(l0)} ${y(v0)}`;
  for (let i = 1; i < t.points.length; i++) {
    const [pl, pv] = t.points[i - 1];
    const [l, v] = t.points[i];
    if (l === pl) d += ` L${xOf(l)} ${y(v)}`;
    else {
      const ym = (y(pv) + y(v)) / 2;
      d += ` C${xOf(pl)} ${ym} ${xOf(l)} ${ym} ${xOf(l)} ${y(v)}`;
    }
  }
  return d;
}

const FILL: Record<RunState, string> = { ran: '#ffc247', never: '#2a1a1d', unknown: '#3b465c' };
const RIM: Record<RunState, string> = { ran: '#fff1c4', never: '#ff6a4f', unknown: '#8b98b0' };

function StationShape({ s, y, selected, onClick }: { s: Station; y: (l: number) => number; selected: boolean; onClick?: () => void }) {
  const x = xOf(s.lane);
  const y0 = y(s.from - 0.5) + 3;
  const y1 = y(s.to + 0.5) - 3;
  const accent = STATION_COLORS[s.kind];
  const fill = FILL[s.state];
  const rim = RIM[s.state];
  const title = `${STATION_LABELS[s.kind]} · line ${s.from}${s.to > s.from ? `–${s.to}` : ''} · ${s.dead ? 'unreachable' : s.state === 'ran' ? `ran ${fmtHits(s.hits ?? 0)}×` : s.state === 'never' ? 'never ran in the tests' : 'runs unknown'}${s.label ? `\n${s.label}` : ''}`;
  const cy = (y0 + y1) / 2;
  let shape: ReactNode;
  if (s.kind === 'entry') shape = <path d={`M${x - 6} ${y0} L${x + 7} ${cy} L${x - 6} ${y1} Z`} fill={accent} stroke="#06101f" strokeWidth={1.5} />;
  else if (s.kind === 'exit') shape = <rect x={x - 6} y={cy - 6} width={12} height={12} fill="#9aa5b8" stroke="#06101f" strokeWidth={1.5} />;
  else if ((s.kind === 'branch' || s.kind === 'switch' || s.kind === 'loop') && y1 - y0 < 16) {
    const r = 7;
    shape = <path d={`M${x} ${cy - r} L${x + r} ${cy} L${x} ${cy + r} L${x - r} ${cy} Z`} fill={fill} stroke={accent} strokeWidth={2} />;
  } else shape = <rect x={x - 5} y={y0} width={10} height={Math.max(8, y1 - y0)} rx={5} fill={fill} stroke={s.kind === 'block' ? rim : accent} strokeWidth={2} />;
  return (
    <g className="tc-station" data-node={s.node} data-kind={s.kind} data-state={s.state} data-selected={selected || undefined} opacity={s.dead ? 0.45 : 1} onClick={onClick} style={{ cursor: onClick ? 'pointer' : undefined }}>
      <title>{title}</title>
      {selected ? <rect className="tc-halo" x={x - 9} y={y0 - 4} width={18} height={Math.max(16, y1 - y0 + 8)} rx={9} /> : null}
      <rect x={x - 9} y={y0 - 3} width={18} height={Math.max(14, y1 - y0 + 6)} fill="transparent" />
      {shape}
      {s.kind === 'loop' ? (
        <text x={x} y={cy + 3} className="tc-glyph">
          ↻
        </text>
      ) : null}
    </g>
  );
}

/**
 * One function as a railway beside its code: stations are control-flow nodes on their lines, rails the paths
 * between them (solid gold = ran in the tests, dotted rust = never ran, slate = unknown). Click a station or a
 * line to select it.
 */
export function TracksCode({ layout, source, coverage, issues, selected, focusLine, onSelect, overlay, testId = 'tracks-code' }: TracksCodeProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(480);
  const { first, last } = layout;
  const n = last - first + 1;
  const y = (l: number) => (l - first + 0.5) * ROW_H;
  const maxColumn = Math.max(layout.lanes - 1, ...layout.loops.map((l) => l.column));
  const tracksW = Math.ceil(PAD_X * 2 + (maxColumn + 0.4) * LANE_W);
  const sel = selected ? (layout.stations.find((s) => s.node === selected) ?? null) : null;
  const hits = overlay?.hits ?? coverage;
  const route = overlay?.route;

  const issueAt = useMemo(() => {
    const m = new Map<number, LineIssue[]>();
    for (const is of issues ?? []) (m.get(is.line) ?? m.set(is.line, []).get(is.line)!).push(is);
    return m;
  }, [issues]);
  const routeLines = useMemo(() => {
    if (route?.coveredLines) return route.coveredLines;
    const set = new Set<number>();
    if (route) for (const s of layout.stations) if (route.stations.has(s.node)) for (let l = s.from; l <= s.to; l++) set.add(l);
    return set;
  }, [route, layout]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    setHeight(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  // keep the selected station / focused line in view
  const target = focusLine && focusLine >= first && focusLine <= last ? focusLine : (sel?.from ?? 0);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !target) return;
    const top = (target - first) * ROW_H;
    if (top < el.scrollTop + ROW_H || top > el.scrollTop + el.clientHeight - ROW_H * 3) el.scrollTop = Math.max(0, top - ROW_H * 4);
  }, [target, first]);
  useEffect(() => {
    if (scroller.current && !target) scroller.current.scrollTop = 0;
  }, [layout, target]);

  const lo = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const hi = Math.min(n, Math.ceil((scrollTop + height) / ROW_H) + OVERSCAN);
  const rows: ReactNode[] = [];
  for (let i = lo; i < hi; i++) {
    const line = first + i;
    const h = hits?.[line - 1];
    const iss = issueAt.get(line);
    const inSel = !!sel && line >= sel.from && line <= sel.to;
    const isBug = overlay?.bug?.line === line;
    rows.push(
      <div
        key={line}
        className="tc-row"
        style={{ top: i * ROW_H }}
        data-sel={inSel || undefined}
        data-focus={focusLine === line || undefined}
        data-route={routeLines.has(line) || undefined}
        data-bug={isBug || undefined}
        data-line={line}
        onClick={onSelect ? () => onSelect(stationAtLine(layout, line)?.node ?? null, line) : undefined}
      >
        <span className="tc-ln">{line}</span>
        <span className="tc-hits" data-k={h === undefined || h === null ? 'none' : h > 0 ? 'hit' : 'miss'}>
          {h === undefined || h === null ? '' : h > 0 ? `×${fmtHits(h)}` : '0'}
        </span>
        <span className="tc-gap" />
        <span className="tc-code">{source ? highlight(source[line - 1] ?? '') : null}</span>
        {iss ? (
          <span className="tc-issue" style={{ color: ISSUE_COLORS[iss[0].kind] }} title={iss.map((x) => `${x.kind}: ${x.message}`).join('\n')}>
            ●
          </span>
        ) : null}
        {overlay?.markers?.get(line) ?? null}
        {overlay?.symptomLine === line ? <span className="tc-symptom" title="Error surfaced here" aria-label="Error surfaced here">!</span> : null}
      </div>,
    );
  }

  const routeColor = route?.color ?? '#ff4fd8';
  return (
    <div className="tc-scroll" ref={scroller} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} data-testid={testId} style={{ ['--tracks-w' as string]: `${tracksW}px` }}>
      <div className="tc-inner" style={{ height: n * ROW_H }}>
        {rows}
        <svg className="tc-svg" width={tracksW} height={n * ROW_H} aria-hidden="false">
          <defs>
            <marker id="tc-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0 0 L8 4 L0 8 Z" fill="#7fd4ff" />
            </marker>
          </defs>
          {layout.tracks.map((t) => (
            <path key={`c${t.key}`} d={railPath(t, y)} className="tc-casing" />
          ))}
          {layout.tracks.map((t) => (
            <path key={t.key} d={railPath(t, y)} className="tc-rail" data-state={t.state} data-kind={t.kind} stroke={RUN_COLORS[t.state]} />
          ))}
          {route && !route.coveredLines
            ? layout.tracks
                .filter((t) => route.stations.has(t.from) && route.stations.has(t.to))
                .map((t) => <path key={`r${t.key}`} d={railPath(t, y)} className="tc-route" stroke={routeColor} />)
            : null}
          {layout.loops.map((lp) => {
            const xs = xOf(lp.fromLane) + 6;
            const xt = xOf(lp.toLane) + 7;
            const xc = xOf(lp.column);
            const y0 = y(lp.y0);
            const y1 = y(lp.y1);
            const r = Math.min(6, Math.max(1, (y0 - y1) / 2));
            return (
              <path
                key={lp.key}
                className="tc-loop"
                data-state={lp.state}
                d={`M${xs} ${y0} L${xc - r} ${y0} Q${xc} ${y0} ${xc} ${y0 - r} L${xc} ${y1 + r} Q${xc} ${y1} ${xc - r} ${y1} L${xt} ${y1}`}
                stroke={lp.state === 'unknown' ? '#7fd4ff' : RUN_COLORS[lp.state]}
                markerEnd="url(#tc-arrow)"
              />
            );
          })}
          {layout.terminals.map((t) => {
            const x = xOf(t.lane);
            const yy = y(t.y - 0.5) + ROW_H - 2;
            return t.kind === 'return' ? (
              <g key={`t${t.node}`} className="tc-buffer">
                <path d={`M${x - 6} ${yy} H${x + 6} M${x - 6} ${yy} v-4 M${x + 6} ${yy} v-4`} />
              </g>
            ) : (
              <g key={`t${t.node}`} className="tc-derail">
                <path d={`M${x - 5} ${yy - 4} L${x + 5} ${yy + 4} M${x + 5} ${yy - 4} L${x - 5} ${yy + 4}`} />
              </g>
            );
          })}
          {layout.jumps.map((j) => (
            <text key={`j${j.key}`} x={xOf(j.lane) + 7} y={y(j.y - 0.5) + ROW_H - 3} className="tc-jump">
              ↷{j.toLine}
            </text>
          ))}
          {overlay?.suspicion
            ? layout.stations
                .filter((s) => (overlay.suspicion!.get(s.node) ?? 0) > 0)
                .map((s) => <circle key={`s${s.node}`} cx={xOf(s.lane)} cy={(y(s.from - 0.5) + y(s.to + 0.5)) / 2} r={11} className="tc-suspect" opacity={overlay.suspicion!.get(s.node)} />)
            : null}
          {layout.stations.map((s) => (
            <StationShape key={s.node} s={s} y={y} selected={s.node === selected} onClick={onSelect ? () => onSelect(s.node, s.from) : undefined} />
          ))}
          {route
            ? layout.stations
                .filter((s) => route.stations.has(s.node))
                .map((s) => (
                  <rect key={`rr${s.node}`} x={xOf(s.lane) - 8} y={y(s.from - 0.5) + 1} width={16} height={Math.max(14, (s.to - s.from + 1) * ROW_H - 2)} rx={8} className="tc-route-ring" stroke={routeColor} />
                ))
            : null}
          {overlay?.crossed
            ? layout.stations
                .filter((s) => overlay.crossed!.has(s.node))
                .map((s) => {
                  const x = xOf(s.lane);
                  const cy = (y(s.from - 0.5) + y(s.to + 0.5)) / 2;
                  return <path key={`x${s.node}`} className="tc-crossed" d={`M${x - 7} ${cy - 7} L${x + 7} ${cy + 7} M${x + 7} ${cy - 7} L${x - 7} ${cy + 7}`} />;
                })
            : null}
          {overlay?.bug?.node
            ? layout.stations
                .filter((s) => s.node === overlay.bug!.node)
                .map((s) => <circle key="bug" className="tc-bug" cx={xOf(s.lane)} cy={(y(s.from - 0.5) + y(s.to + 0.5)) / 2} r={12} />)
            : null}
        </svg>
      </div>
    </div>
  );
}
