import { useEffect, useRef, useState } from 'react';
import { useApp, type Source } from '../app/store';
import { clearSelection, enterBuilding, exitBuilding, loadCity, applyFilter, selectFloor, selectStation } from '../app/actions';
import * as training from '../app/training';
import { CityView } from './CityView';
import { CommandPalette } from './CommandPalette';
import { Blocks, HudWindow } from './Hud';
import { Interior } from './interior/Interior';
import { Cartographer } from './Cartographer';
import { Tactics } from './tactics/Tactics';
import { Defend } from './defend/Defend';
import * as defend from '../defend/store';
import { openDefend } from '../defend/store';
import { RepoPanel } from './RepoPanel';
import { MissionPanel, ResultCard, TrainingPanel } from './Training';
import { Tooltip } from './Tooltip';
import { Game } from './siege/Game';
import * as siege from '../app/siege';
import { openRaid, openSiege, useGame } from '../app/siege';
import { ConsolePanel } from './panels/ConsolePanel';
import { Inspector } from './panels/Inspector';
import { LensPanel } from './panels/LensPanel';
import { ScanPanel } from './panels/ScanPanel';
import { SettingsPanel } from './panels/SettingsPanel';
import { MinimapPanel, TimelinePanel } from './panels/TimelinePanel';
import type { MockPreset } from '../mock/generator';

function initialSource(): Source {
  const q = new URLSearchParams(window.location.search);
  const model = q.get('model');
  if (model) return { kind: 'url' as const, url: model };
  const repo = q.get('repo');
  const via = q.get('via');
  if (repo) return { kind: 'github', repo, ...(q.get('ref') ? { ref: q.get('ref')! } : {}), ...(via === 'server' || via === 'browser' ? { via } : {}) };
  const preset = (q.get('preset') ?? 'medium') as MockPreset;
  return { kind: 'mock' as const, preset: ['small', 'medium', 'large'].includes(preset) ? preset : 'medium', seed: Number(q.get('seed') ?? 7) || 7 };
}

// handle for end-to-end tests and the browser console
(window as unknown as { __gitadelApp?: unknown }).__gitadelApp = { useApp, training, actions: { enterBuilding, exitBuilding, selectFloor, selectStation, loadCity }, defend, siege };

const seedParam = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

export function App() {
  const status = useApp((s) => s.status);
  const inside = useApp((s) => s.interior !== null);
  const playing = useGame((s) => s.mode !== null);
  const [tacticsOpen, setTacticsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const routed = useRef(false);

  useEffect(() => {
    loadCity(initialSource());
  }, []);

  // ?tactics opens the tactical coding match; ?train opens the training grounds, ?puzzle=<id> (or daily) starts a puzzle, ?defend[=<level>] opens Defend,
  // ?siege[=<seed>] and ?raid[=<seed>] open the games
  useEffect(() => {
    if (status !== 'ready' || routed.current) return;
    routed.current = true;
    const q = new URLSearchParams(window.location.search);
    const puzzle = q.get('puzzle');
    if (q.has('tactics')) setTacticsOpen(true);
    else if (puzzle) void training.startPuzzle(puzzle);
    else if (q.has('train')) void training.openTraining();
    else if (q.has('defend')) openDefend(q.get('defend') || undefined);
    else if (q.has('siege')) openSiege({ seed: seedParam(q.get('siege')) });
    else if (q.has('raid')) openRaid({ seed: seedParam(q.get('raid')) });
  }, [status]);

  return (
    <div
      style={{ position: 'absolute', inset: 0 }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) loadCity({ kind: 'file', name: f.name, text: await f.text() });
      }}
    >
      <CityView />
      {status === 'ready' && !inside && !playing ? <Hud onTactics={() => setTacticsOpen(true)} /> : null}
      {inside ? <Interior /> : playing ? null : <Tooltip />}
      <Game />
      <CommandPalette />
      {status === 'ready' && !playing ? <TrainingPanel /> : null}
      {status === 'ready' && !playing ? <ResultCard /> : null}
      <LoadingScreen />
      <RepoPanel />
      <Defend />
      {tacticsOpen && status === 'ready' ? <Tactics onClose={() => setTacticsOpen(false)} /> : null}
      <PerfOverlay />
      {dragging ? <div className="drop-hint">drop a CityModel json to build its city</div> : null}
    </div>
  );
}

function Hud({ onTactics }: { onTactics: () => void }) {
  const [mapOpen, openMap] = useState(false);
  const highlight = useApp((s) => s.highlight);
  const set = useApp((s) => s.set);
  const session = useApp((s) => s.session);
  return (
    <div className="hud-layer" data-testid="hud">
      <div className="hud-col hud-col--left">
        {session ? <MissionPanel /> : <ScanPanel />}
        <LensPanel />
      </div>
      <button className="cartographer-mobile hud-btn" onClick={() => openMap(true)}>Cartographer</button>
      {mapOpen && <Cartographer close={() => openMap(false)} />}
      <div className="hud-top">
        <button className="hud-btn" onClick={() => openMap(true)}>Cartographer</button>
        <button className="hud-btn" onClick={onTactics}>♜ tactical coding</button>
        <button type="button" className="g-play g-play--siege" onClick={() => openSiege()} data-testid="open-siege" title="Siege: defend this codebase from the bugs every release brings">
          ⚔ Siege
        </button>
        <button type="button" className="g-play g-play--raid" onClick={() => openRaid()} data-testid="open-raid" title="Raid: send bugs into this codebase and find where its tests are thin">
          🗡️ Raid
        </button>
        <button type="button" className="hud-btn hud-btn--repo" onClick={() => set({ repoOpen: true })} data-testid="open-repo" title="Build the city of any GitHub repository">
          ⌂ open repo
        </button>
        <button type="button" className="hud-btn" onClick={() => set({ paletteOpen: true })} data-testid="open-palette">
          ⌕ find structure <span className="kbd">Ctrl K</span>
        </button>
        <button type="button" className="hud-btn hud-btn--train" onClick={() => void training.openTraining()} data-testid="open-training" title="Puzzles from this city: Bug Hunt and Blast Radius">
          ⚔ training
        </button>
        <button type="button" className="hud-btn hud-btn--defend" onClick={() => openDefend()} data-testid="open-defend" title="Defend: build tests from cards and catch the goblins hiding in the code">
          🛡 defend
        </button>
        {highlight ? (
          <button
            type="button"
            className="hud-btn hud-btn--primary"
            onClick={() => {
              set({ highlight: null });
              applyFilter();
            }}
          >
            clear highlight ({highlight.length})
          </button>
        ) : null}
        <button type="button" className="hud-btn" onClick={clearSelection} title="Deselect (Esc)">
          ✕
        </button>
      </div>
      <div className="hud-col hud-col--right">
        <Inspector />
        <ConsolePanel />
        <MinimapPanel />
        <SettingsPanel />
      </div>
      <div className="hud-bottom">
        <p className="hud-caption" style={{ gridColumn: 1, margin: 0 }}>
          {session?.status === 'done'
            ? 'Puzzle over · green = found, red = missed, grey ✕ = wrong guess · pick the next puzzle from the mission panel'
            : session?.puzzle.kind === 'blast-radius'
              ? 'Click a building · P probe its dependencies · M mark it as affected · submit when ready'
              : session
                ? 'Follow the clues · Double-click a selected building (or Enter) to go inside · accuse a station'
                : 'Drag to pan · Scroll to zoom · Q/E rotate · Click a building · Double-click it again (or Enter) to go inside'}
        </p>
        {session ? null : <TimelinePanel />}
      </div>
    </div>
  );
}

function LoadingScreen() {
  const status = useApp((s) => s.status);
  const progress = useApp((s) => s.progress);
  const error = useApp((s) => s.error);
  const source = useApp((s) => s.source);
  const set = useApp((s) => s.set);
  const repoOpen = useApp((s) => s.repoOpen);
  if ((status !== 'loading' && status !== 'error') || repoOpen) return null;
  const label =
    source.kind === 'mock' ? `${source.preset} mock · seed ${source.seed}` : source.kind === 'url' ? source.url : source.kind === 'github' ? `github.com/${source.repo.replace(/^https?:\/\/(www\.)?github\.com\//, '')}${source.ref ? ` @ ${source.ref}` : ''}` : source.name;
  return (
    <div className="overlay-screen" data-testid="loading">
      <HudWindow id="hud-loading" title={status === 'error' ? 'Survey failed' : 'Surveying the repository'} hint={status === 'error' ? 'error' : 'linking'} accent={status === 'error' ? '#f87171' : undefined}>
        <div className="title-big">Gitadel</div>
        <div className="title-sub">{label}</div>
        {status === 'loading' ? (
          <>
            <Blocks value={progress.fraction} />
            <div className="hud-label">{progress.stage}…</div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 10 }}>{error?.message}</div>
            {error?.details.length ? (
              <ul className="err-list">
                {error.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            ) : null}
            <div className="hud-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {source.kind === 'github' && source.via !== 'browser' ? (
                <button type="button" className="hud-btn" onClick={() => loadCity({ ...source, via: 'browser' })}>
                  analyze in the browser instead
                </button>
              ) : null}
              <button type="button" className="hud-btn" onClick={() => set({ repoOpen: true })}>
                open another repository
              </button>
              <button type="button" className="hud-btn hud-btn--primary" onClick={() => loadCity({ kind: 'mock', preset: 'medium', seed: 7 })}>
                build a demo city instead
              </button>
            </div>
          </>
        )}
      </HudWindow>
    </div>
  );
}

function PerfOverlay() {
  const show = useApp((s) => s.showPerf);
  const stats = useApp((s) => s.stats);
  if (!show || !stats) return null;
  return (
    <div className="perf" data-testid="perf">
      {stats.fps} fps · {stats.frameMs} ms · {stats.drawCalls} draws · {(stats.triangles / 1000).toFixed(0)}k tris · {stats.buildings.toLocaleString()} bldg · {stats.particles} fx · lod{' '}
      {stats.lod} · {stats.pixelsPerTile}px/tile
    </div>
  );
}
