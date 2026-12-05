import { useEffect, useMemo } from 'react';
import { enterBuilding, exitBuilding, selectFloor, selectStation } from '../../app/actions';
import { useApp, type InteriorState, type PuzzleSession } from '../../app/store';
import { accuse, buildingOf, canAccuse } from '../../app/training';
import type { FileDetail, FileDetailSymbol } from '../../contract';
import type { CityData } from '../../engine/data/types';
import { languageColor } from '../../engine/mapping/visual';
import { BADGE_INFO, floorsOf, type Floor } from '../../interior/floors';
import { FAILING_TEST_COLOR, RUN_COLORS, STATION_COLORS, STATION_LABELS, coverageColor } from '../../interior/palette';
import { layoutTracks, stationAtLine, suspicion, traceClues, type TrackLayout } from '../../interior/tracks';
import { MissionPanel } from '../Training';
import { basename, dirname, fmtNum, fmtPct, langMark } from '../format';
import { Cutaway } from './Cutaway';
import { fmtHits } from './highlight';
import { TracksCode, type TracksOverlay } from './TracksCode';

const SOURCE_LABEL = { api: 'analysis server', browser: 'analyzed in the browser', mock: 'synthesized demo', model: 'city model only', puzzle: 'puzzle · code before the fix' } as const;

/** Inside a building: the cutaway (one floor per function) and the selected function as tracks beside its code. */
export function Interior() {
  const it = useApp((s) => s.interior);
  const data = useApp((s) => s.data);
  const session = useApp((s) => s.session);

  useEffect(() => {
    if (!it) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') {
        if (useApp.getState().paletteOpen) return;
        exitBuilding();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const cur = useApp.getState().interior;
        if (!cur?.detail) return;
        const { floors } = floorsOf(cur.detail);
        if (!floors.length) return;
        const i = floors.findIndex((f) => f.symbolId === cur.symbol);
        const next = Math.max(0, Math.min(floors.length - 1, (i < 0 ? 0 : i) + (e.key === 'ArrowUp' ? 1 : -1)));
        selectFloor(floors[next].symbolId);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [it]);

  if (!it || !data) return null;
  const f = data.files;
  const path = f.paths[it.building];
  const lang = data.languages[f.lang[it.building]];
  const color = languageColor(lang);
  return (
    <div className="interior" data-testid="interior">
      <header className="interior-bar">
        <button type="button" className="hud-btn hud-btn--primary" onClick={exitBuilding} data-testid="exit-building">
          ◂ city <span className="kbd">Esc</span>
        </button>
        <span className="insp-mark" style={{ background: color, borderColor: color, color: '#0b1020' }}>
          {langMark(lang)}
        </span>
        <div className="interior-title">
          <b>{basename(path)}</b>
          <span>{dirname(path) || '/'}</span>
        </div>
        {it.detail ? <FileChips detail={it.detail} /> : null}
        <span className="interior-source">{it.source ? SOURCE_LABEL[it.source] : ''}</span>
      </header>
      {it.status === 'loading' ? <div className="interior-msg">opening the building…</div> : null}
      {it.status === 'error' ? (
        <div className="interior-msg interior-msg--bad" data-testid="interior-error">
          <b>{it.error?.message}</b>
          {it.error?.details.slice(0, 4).map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      ) : null}
      {it.status === 'ready' && it.detail ? <InteriorBody data={data} it={it} detail={it.detail} session={session} /> : null}
    </div>
  );
}

function FileChips({ detail }: { detail: FileDetail }) {
  let exe = 0;
  let hit = 0;
  for (const c of detail.coverage ?? []) {
    if (c === null) continue;
    exe++;
    if (c > 0) hit++;
  }
  const todos = detail.issues.filter((i) => i.kind === 'todo').length;
  return (
    <div className="hud-wrap interior-chips">
      <span className="hud-chip">
        <span className="hud-chip__k">lines</span> {fmtNum(detail.lineCount)}
      </span>
      <span className="hud-chip">
        <span className="hud-chip__k">functions</span> {floorsOf(detail).floors.length}
      </span>
      <span className="hud-chip">
        <span className="hud-chip__k">tests ran</span> {detail.coverage ? fmtPct(exe ? hit / exe : 0) : 'unknown'}
      </span>
      {todos ? (
        <span className="hud-chip">
          <span className="hud-chip__k">TODO</span> {todos}
        </span>
      ) : null}
    </div>
  );
}

function InteriorBody({ data, it, detail, session }: { data: CityData; it: InteriorState; detail: FileDetail; session: PuzzleSession | null }) {
  const { floors, wings } = useMemo(() => floorsOf(detail), [detail]);
  const floor = floors.find((x) => x.symbolId === it.symbol) ?? null;
  const sym = floor ? (detail.symbols.find((s) => s.id === floor.symbolId) ?? null) : null;
  const layout = useMemo<TrackLayout>(() => layoutTracks(sym ?? { lines: [1, Math.max(1, detail.lineCount)] }, detail.coverage), [sym, detail]);
  const node = it.node ?? (it.line ? (stationAtLine(layout, it.line)?.node ?? null) : null);

  // Bug Hunt layers: only inside the building the puzzle is about
  const bh = session?.puzzle.kind === 'bug-hunt' && buildingOf(session.puzzle.bugHunt.fileId) === it.building ? session.puzzle.bugHunt : null;
  const revealed = !!bh && session?.status === 'done';
  const frame = bh?.report.stack[0];
  const sameFile = frame && (frame.fileId ? frame.fileId === bh?.fileId : frame.path === data.files.paths[it.building]);
  const symptomLine = sameFile && frame?.line && frame.line >= layout.first && frame.line <= layout.last ? frame.line : undefined;
  const traceLines = useMemo(() => new Set(bh?.failingTrace), [bh]);
  const clues = useMemo(() => traceClues(layout, traceLines), [layout, traceLines]);
  const overlay = useMemo<TracksOverlay | undefined>(() => {
    if (!bh || !session) return undefined;
    const route = new Set(clues.map((clue) => clue.node));
    const o: TracksOverlay = { route: { stations: route, color: FAILING_TEST_COLOR, coveredLines: traceLines }, symptomLine };
    if (session.hints.includes('lens')) o.suspicion = new Map([...route].map((n) => [n, suspicion(layout.stations.find((s) => s.node === n)?.hits)]));
    o.crossed = new Set(session.accused.filter((a) => a.symbolId === it.symbol && a.nodeId).map((a) => a.nodeId!));
    if (revealed && it.symbol === bh.symbolId) o.bug = { node: bh.nodeId ?? stationAtLine(layout, bh.line)?.node ?? null, line: bh.line };
    return o;
  }, [bh, session, layout, revealed, it.symbol, clues, traceLines, symptomLine]);
  const marks = useMemo(() => {
    const m = new Map<string, string>();
    if (!bh || !session) return m;
    for (const a of session.accused) m.set(a.symbolId, '✕');
    if (session.hints.includes('function') && !revealed) m.set(bh.symbolId, '🔎');
    if (revealed) m.set(bh.symbolId, '🐞');
    return m;
  }, [bh, session, revealed]);

  return (
    <div className="interior-body">
      <aside className="interior-left">
        {floors.length ? (
          <Cutaway name={basename(data.files.paths[it.building])} floors={floors} wings={wings} coverage={detail.coverage} selected={it.symbol} onSelect={selectFloor} marks={marks} />
        ) : (
          <div className="interior-msg">No functions found in this file: showing its code.</div>
        )}
        <Legend />
      </aside>
      <main className="interior-main">
        {floor ? <FloorHeader floor={floor} /> : <div className="floor-head"><b>{basename(data.files.paths[it.building])}</b><span>whole file</span></div>}
        {it.warnings.length ? <div className="int-warn">{it.warnings[0]}</div> : null}
        {!detail.source ? <div className="int-warn">This data source sends no source text: only the structure is shown.</div> : null}
        {bh && (clues.length > 0 || symptomLine !== undefined) ? (
          <ClueBar clues={clues} layout={layout} selected={node} symptomLine={symptomLine} />
        ) : null}
        {layout.stations.length > 1 && <label>Jump to control-flow station <select value={node ?? ''} onChange={e => {
          const station = layout.stations.find(s => s.node === e.target.value);
          if (station) selectStation(station.node, station.from);
        }}><option value="">Choose station</option>{layout.stations.map(s => <option key={s.node} value={s.node}>{s.kind} · line {s.from}</option>)}</select></label>}
        <TracksCode layout={layout} source={detail.source} coverage={detail.coverage} issues={detail.issues} selected={node} focusLine={it.line} onSelect={selectStation} overlay={overlay} />
      </main>
      <aside className="interior-right">
        {session ? <MissionPanel /> : null}
        <StationCard layout={layout} node={node} sym={sym} it={it} bug={bh && revealed ? bh : null} symptomSelected={symptomLine !== undefined && it.line === symptomLine} hunting={!!session && session.puzzle.kind === 'bug-hunt' && session.status === 'playing'} />
      </aside>
    </div>
  );
}

function ClueBar({ clues, layout, selected, symptomLine }: {
  clues: ReturnType<typeof traceClues>;
  layout: TrackLayout;
  selected: string | null;
  symptomLine?: number;
}) {
  const index = clues.findIndex((clue) => clue.node === selected);
  const go = (i: number) => selectStation(clues[i].node, clues[i].line);
  return (
    <section className="clue-bar" aria-label="Bug Hunt clues">
      {clues.length > 0 ? (
        <div className="clue-controls">
          <span className="clue-caption">
            <b>Failing test clues</b>
            <span>Source order</span>
          </span>
          <button type="button" className="hud-btn" disabled={index <= 0} onClick={() => go(index - 1)}>Previous clue</button>
          <button type="button" className="hud-btn" disabled={index === clues.length - 1} onClick={() => go(index + 1)}>Next clue</button>
          <span role="status">{index >= 0 ? `Clue ${index + 1} of ${clues.length} · line ${clues[index].line}` : `${clues.length} clues on this floor`}</span>
        </div>
      ) : null}
      {symptomLine !== undefined ? (
        <button type="button" className="hud-btn clue-symptom" onClick={() => selectStation(stationAtLine(layout, symptomLine)?.node ?? null, symptomLine)}>
          Error surfaced here · line {symptomLine}
        </button>
      ) : null}
    </section>
  );
}

function FloorHeader({ floor }: { floor: Floor }) {
  return (
    <div className="floor-head" data-testid="floor-head">
      <b>{floor.name}</b>
      <span>
        {floor.kind} · lines {floor.lines[0]}–{floor.lines[1]} · {floor.complexity} paths · nesting {floor.maxNesting}
        {floor.coverage !== null ? (
          <>
            {' '}
            · <span style={{ color: coverageColor(floor.coverage) }}>{fmtPct(floor.coverage)} ran</span>
          </>
        ) : null}
      </span>
      <span className="floor-badges">
        {floor.badges.map((b) => (
          <span key={b} className="hud-chip" style={{ color: BADGE_INFO[b].color }}>
            {BADGE_INFO[b].icon} {BADGE_INFO[b].label}
          </span>
        ))}
      </span>
    </div>
  );
}

function StationCard({
  layout,
  node,
  sym,
  it,
  bug,
  hunting,
  symptomSelected,
}: {
  layout: TrackLayout;
  node: string | null;
  sym: FileDetailSymbol | null;
  it: InteriorState;
  bug: { symbolId: string; nodeId?: string; line: number; fix: { line: number; before: string; after: string }[] } | null;
  hunting: boolean;
  symptomSelected: boolean;
}) {
  const st = node ? layout.stations.find((s) => s.node === node) : undefined;
  const calls = sym?.calls ?? [];
  const local = new Map((it.detail?.symbols ?? []).map((s) => [s.id, s.name ?? s.id]));
  const bugHere = !!bug && sym?.id === bug.symbolId && !!st && (st.node === bug.nodeId || (bug.line >= st.from && bug.line <= st.to));
  return (
    <section className="station-card" data-testid="station-card">
      {symptomSelected ? <p className="station-symptom">The stack trace points here. Check the other clues for what caused the error.</p> : null}
      {st ? (
        <div className="station-info" style={{ borderColor: STATION_COLORS[st.kind] }} data-testid="room-info">
          <b style={{ color: STATION_COLORS[st.kind] }}>{STATION_LABELS[st.kind]}</b>
          {st.label ? <code>{st.label}</code> : null}
          <em>
            line {st.from}
            {st.to > st.from ? `–${st.to}` : ''} ·{' '}
            <span style={{ color: RUN_COLORS[st.state] }}>{st.dead ? 'unreachable' : st.state === 'ran' ? `ran ${fmtHits(st.hits ?? 0)}× in the tests` : st.state === 'never' ? 'never ran in the tests' : 'runs unknown'}</span>
          </em>
          {hunting ? (
            <button type="button" className="hud-btn accuse-btn" disabled={!canAccuse()} onClick={accuse} data-testid="accuse">
              🐞 accuse this station
            </button>
          ) : null}
          {bugHere ? (
            <div className="code-fix" data-testid="fix-diff">
              <span className="hud-label">the fix · line {bug!.line}</span>
              {bug!.fix.map((x) => (
                <div key={x.line} style={{ display: 'grid', gap: 2 }}>
                  <code className="diff-del">− {x.before.trim()}</code>
                  <code className="diff-add">+ {x.after.trim()}</code>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="station-info station-info--empty">{hunting ? 'Pick the station you think holds the bug: click it on the tracks or click its line.' : 'Click a station on the tracks (or a line of code) to inspect it.'}</div>
      )}
      {calls.length ? (
        <div className="station-calls">
          <span className="hud-label">calls from this function</span>
          {calls.slice(0, 14).map((c, k) =>
            c.symbolId ? (
              <button key={k} type="button" className="insp-link" onClick={() => selectFloor(c.symbolId!)} title={`line ${c.line}`}>
                <i style={{ background: '#7fd4ff' }} />
                <span>{local.get(c.symbolId) ?? c.symbolId}</span>
                <em>L{c.line}</em>
              </button>
            ) : (
              <button
                key={k}
                type="button"
                className="insp-link"
                disabled={!c.external?.fileId || buildingOf(c.external.fileId) < 0}
                onClick={() => c.external?.fileId && void enterBuilding(buildingOf(c.external.fileId))}
                title={c.external?.path ?? ''}
              >
                <i style={{ background: '#c77dff' }} />
                <span>{c.external?.name}</span>
                <em>{c.external?.fileId ? basename(c.external.path ?? '') : 'external'}</em>
              </button>
            ),
          )}
        </div>
      ) : null}
    </section>
  );
}

function Legend() {
  return (
    <div className="tracks-legend" data-testid="tracks-legend">
      <span>
        <b style={{ background: RUN_COLORS.ran }} /> ran in the tests
      </span>
      <span>
        <b className="dotted" style={{ borderColor: RUN_COLORS.never }} /> never ran
      </span>
      <span>
        <b style={{ background: RUN_COLORS.unknown }} /> no coverage data
      </span>
      <span className="tracks-legend__glyphs">
        <span>
          <i>◆</i> junction
        </span>
        <span>
          <i>↻</i> loop back
        </span>
        <span>
          <i className="buf">┴</i> return
        </span>
        <span>
          <i className="der">✕</i> throw
        </span>
      </span>
      <span className="tracks-legend__hint">Floors = functions · siding = code inside an if / loop · ↑↓ change floor</span>
    </div>
  );
}
