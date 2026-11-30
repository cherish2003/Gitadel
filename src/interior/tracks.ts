import type { CfgEdge, CfgEdgeKind, CfgNode, CfgNodeKind, FileDetailSymbol } from '../contract';
import type { RunState } from './palette';

/**
 * Railway layout of one function, drawn beside its code: y is in source lines (line L spans L-0.5 .. L+0.5), x in
 * lanes. Every control-flow node is a station on its lines; edges are tracks. The layout is a greedy metro map:
 * a node takes the leftmost lane among the tracks arriving at it; the track to the node's farthest successor keeps
 * the lane (the "trunk"), nearer successors branch off to the right (so code inside an if or a loop sits on a
 * siding, like indentation). Loops are arcs back up, returns end in buffer stops, throws derail. When more than
 * `maxLanes` tracks would run side by side, the extra ones become jump markers.
 */

export interface Station {
  node: string;
  kind: CfgNodeKind;
  lane: number;
  from: number;
  to: number;
  top: number;
  bottom: number;
  state: RunState;
  hits?: number;
  dead: boolean;
  label?: string;
}

export interface Track {
  key: string;
  from: string;
  to: string;
  kind: CfgEdgeKind;
  state: RunState;
  /** Polyline in (lane, y). */
  points: [number, number][];
}

/** A back edge (loop, `continue`): an arc to the right of both lanes, from the source's bottom up to the target. */
export interface LoopArc {
  key: string;
  from: string;
  to: string;
  kind: CfgEdgeKind;
  state: RunState;
  fromLane: number;
  toLane: number;
  /** Lane coordinate of the arc's outer side. */
  column: number;
  y0: number;
  y1: number;
}

/** A return (buffer stop) or a throw that leaves the function (derailment). */
export interface Terminal {
  node: string;
  kind: 'return' | 'throw';
  lane: number;
  y: number;
}

/** An edge drawn as a "→ line N" marker because every lane was busy. */
export interface Jump {
  key: string;
  from: string;
  to: string;
  kind: CfgEdgeKind;
  lane: number;
  y: number;
  toLine: number;
}

export interface TrackLayout {
  first: number;
  last: number;
  lanes: number;
  stations: Station[];
  tracks: Track[];
  loops: LoopArc[];
  terminals: Terminal[];
  jumps: Jump[];
}

export const MAX_LANES = 6;
const PAD = 0.38;

const stateOf = (hits: number | undefined, dead?: boolean): RunState => (dead ? 'never' : hits === undefined ? 'unknown' : hits > 0 ? 'ran' : 'never');

/** Hits of a node: its own count, else the busiest executable line of its range in per-line coverage. */
function nodeHits(n: CfgNode, coverage: readonly (number | null)[] | undefined): number | undefined {
  if (n.hits !== undefined) return n.hits;
  if (!coverage) return undefined;
  let best: number | undefined;
  for (let l = n.lines[0]; l <= n.lines[1]; l++) {
    const h = coverage[l - 1];
    if (h !== null && h !== undefined) best = Math.max(best ?? 0, h);
  }
  return best;
}

export function layoutTracks(sym: Pick<FileDetailSymbol, 'lines' | 'cfg'>, coverage?: readonly (number | null)[], maxLanes = MAX_LANES): TrackLayout {
  const first = sym.lines[0];
  const last = Math.max(first, sym.lines[1]);
  const clamp = (l: number) => Math.max(first, Math.min(last, l));
  const raw = sym.cfg?.nodes.length ? sym.cfg.nodes : [{ id: 'body', kind: 'block' as const, lines: [first, last] as [number, number] }];

  // order: entry first, exit last, the rest by first line (creation order breaks ties)
  const nodes = raw
    .map((n, i) => ({ n, i, from: clamp(n.lines[0]), to: clamp(Math.max(n.lines[0], n.lines[1])) }))
    .sort((a, b) => {
      const ka = a.n.kind === 'entry' ? -1 : a.n.kind === 'exit' ? 1 : 0;
      const kb = b.n.kind === 'entry' ? -1 : b.n.kind === 'exit' ? 1 : 0;
      return ka - kb || a.from - b.from || a.i - b.i;
    });
  const pos = new Map(nodes.map((x, k) => [x.n.id, k]));
  const byId = new Map(nodes.map((x) => [x.n.id, x]));
  const exitId = nodes.find((x) => x.n.kind === 'exit')?.n.id;

  // edges, de-duplicated; forward / back / terminal
  const seen = new Set<string>();
  const forwardIn = new Map<string, CfgEdge[]>();
  const forwardOut = new Map<string, CfgEdge[]>();
  const back: CfgEdge[] = [];
  const terminal: CfgEdge[] = [];
  for (const e of sym.cfg?.edges ?? []) {
    const kind = e.kind ?? 'next';
    const key = `${e.from}>${e.to}:${kind}`;
    if (seen.has(key) || !pos.has(e.from) || !pos.has(e.to)) continue;
    seen.add(key);
    const edge: CfgEdge = { ...e, kind };
    if (e.to === exitId && (kind === 'return' || kind === 'exception')) terminal.push(edge);
    else if (pos.get(e.to)! <= pos.get(e.from)!) back.push(edge);
    else {
      (forwardIn.get(e.to) ?? forwardIn.set(e.to, []).get(e.to)!).push(edge);
      (forwardOut.get(e.from) ?? forwardOut.set(e.from, []).get(e.from)!).push(edge);
    }
  }

  const stations: Station[] = [];
  const stationOf = new Map<string, Station>();
  const tracks: Track[] = [];
  const jumps: Jump[] = [];
  const terminals: Terminal[] = [];
  const busy: (string | null)[] = [];
  const pending = new Map<string, { edge: CfgEdge; lane: number; fromLane: number; y0: number; mid0: number }>();
  const keyOf = (e: CfgEdge) => `${e.from}>${e.to}:${e.kind}`;
  const free = (min: number) => {
    for (let l = min; l < maxLanes; l++) if (!busy[l]) return l;
    return -1;
  };
  const edgeState = (e: CfgEdge): RunState => {
    if (e.hits !== undefined) return e.hits > 0 ? 'ran' : 'never';
    const a = stationOf.get(e.from)?.state ?? 'unknown';
    const b = byId.get(e.to) ? stateOf(nodeHits(byId.get(e.to)!.n, coverage), byId.get(e.to)!.n.dead) : 'unknown';
    if (a === 'never' || b === 'never') return 'never';
    return a === 'ran' && b === 'ran' ? 'ran' : 'unknown';
  };

  for (const x of nodes) {
    const id = x.n.id;
    const arriving = (forwardIn.get(id) ?? []).map((e) => pending.get(keyOf(e))).filter((p): p is NonNullable<typeof p> => !!p);
    let lane = arriving.length ? Math.min(...arriving.map((p) => p.lane)) : free(0);
    if (lane < 0) lane = 0;
    const top = x.from - PAD;
    const bottom = x.to + PAD;
    const mid = (x.from + x.to) / 2;
    const hits = nodeHits(x.n, coverage);
    const st: Station = {
      node: id,
      kind: x.n.kind,
      lane,
      from: x.from,
      to: x.to,
      top,
      bottom,
      state: stateOf(hits, x.n.dead),
      ...(hits !== undefined ? { hits } : {}),
      dead: x.n.dead === true,
      ...(x.n.label ? { label: x.n.label } : {}),
    };
    stations.push(st);
    stationOf.set(id, st);

    // tracks arriving here: switch out after the source, run down the lane, switch in before the station
    for (const p of arriving) {
      pending.delete(keyOf(p.edge));
      if (busy[p.lane] === keyOf(p.edge)) busy[p.lane] = null;
      let points: [number, number][];
      if (top < p.y0 + 0.2) {
        const y = Math.max(p.mid0, mid);
        points = [
          [p.fromLane, y],
          [lane, y],
        ];
      } else {
        const d = Math.min(0.5, (top - p.y0) / 3);
        points = [[p.fromLane, p.y0]];
        if (p.lane !== p.fromLane) points.push([p.lane, p.y0 + d]);
        if (p.lane !== lane) points.push([p.lane, top - d]);
        points.push([lane, top]);
      }
      tracks.push({ key: keyOf(p.edge), from: p.edge.from, to: id, kind: p.edge.kind ?? 'next', state: edgeState(p.edge), points });
    }

    // tracks leaving: the farthest non-exception successor keeps the lane, nearer ones take sidings to the right
    const outs = (forwardOut.get(id) ?? []).slice().sort((a, b) => pos.get(a.to)! - pos.get(b.to)!);
    if (!outs.length) continue;
    const trunk = [...outs].reverse().find((e) => e.kind !== 'exception') ?? outs[outs.length - 1];
    busy[lane] = null;
    const order = [trunk, ...outs.filter((e) => e !== trunk)];
    for (const e of order) {
      const target = byId.get(e.to)!;
      const l = e === trunk ? lane : free(lane + 1);
      if (l < 0) {
        jumps.push({ key: keyOf(e), from: id, to: e.to, kind: e.kind ?? 'next', lane, y: bottom, toLine: target.from });
        continue;
      }
      busy[l] = keyOf(e);
      pending.set(keyOf(e), { edge: e, lane: l, fromLane: lane, y0: bottom, mid0: mid });
    }
  }

  // returns and uncaught throws end where they are
  for (const e of terminal) {
    const st = stationOf.get(e.from);
    if (st) terminals.push({ node: st.node, kind: e.kind === 'return' ? 'return' : 'throw', lane: st.lane, y: st.bottom });
  }

  // back edges: arcs to the right of both lanes, stacked outwards when they overlap
  const loops: LoopArc[] = [];
  for (const e of back.sort((a, b) => stationOf.get(b.from)!.bottom - stationOf.get(a.from)!.bottom)) {
    const a = stationOf.get(e.from)!;
    const b = stationOf.get(e.to)!;
    const y0 = a.bottom;
    const y1 = (b.top + b.bottom) / 2;
    let column = Math.max(a.lane, b.lane) + 0.55;
    for (const other of loops) if (!(other.y1 > y0 || other.y0 < y1) && Math.abs(other.column - column) < 0.2) column = other.column + 0.25;
    loops.push({ key: keyOf(e), from: e.from, to: e.to, kind: e.kind ?? 'back', state: edgeState(e), fromLane: a.lane, toLane: b.lane, column, y0, y1 });
  }

  let lanes = 1;
  for (const s of stations) lanes = Math.max(lanes, s.lane + 1);
  for (const t of tracks) for (const [l] of t.points) lanes = Math.max(lanes, l + 1);
  return { first, last, lanes, stations, tracks, loops, terminals, jumps };
}

/** The station drawn on a source line (the innermost one: shortest range), or null. */
export function stationAtLine(layout: TrackLayout, line: number): Station | null {
  let best: Station | null = null;
  for (const s of layout.stations) {
    if (line < s.from || line > s.to || s.kind === 'exit') continue;
    if (!best || s.to - s.from < best.to - best.from) best = s;
  }
  return best;
}

/** Stations the given lines pass through (e.g. a failing test's trace). */
export function stationsOnLines(layout: TrackLayout, lines: Iterable<number>): Set<string> {
  const set = new Set(lines);
  const out = new Set<string>();
  for (const s of layout.stations) {
    if (s.kind === 'entry' || s.kind === 'exit') continue;
    for (let l = s.from; l <= s.to; l++) {
      if (set.has(l)) {
        out.add(s.node);
        break;
      }
    }
  }
  return out;
}

/** One reached line per station, sorted for reading rather than execution. */
export function traceClues(layout: TrackLayout, lines: ReadonlySet<number>) {
  if (!lines.size) return [];
  return layout.stations.flatMap((station) => {
    if (station.kind === 'entry' || station.kind === 'exit') return [];
    for (let line = station.from; line <= station.to; line++) {
      if (lines.has(line)) return [{ node: station.node, line }];
    }
    return [];
  }).sort((a, b) => a.line - b.line);
}

/** How suspicious a station on the failing route is: 1 = passing tests never run it, falling the more they do. */
export function suspicion(passingHits: number | undefined): number {
  return passingHits === undefined ? 0.5 : 1 / (1 + Math.log1p(passingHits));
}
