import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { exitBuilding } from '../app/actions';
import { getEngine, useApp, type PuzzleSession } from '../app/store';
import {
  buyHint,
  closeResult,
  closeTraining,
  dailyPuzzle,
  endSession,
  giveUp,
  nextPuzzle,
  openFrame,
  probe,
  probesLeft,
  resultText,
  startPuzzle,
  submitBlast,
  toggleMark,
  buildingOf,
} from '../app/training';
import type { Puzzle, PuzzleDifficulty } from '../contract';
import { BUG_PATTERN_INFO, HINT_COSTS, HINT_LABELS, HINTS_FOR, MAX_GUESSES, overallRating, repoKey, type Verdict } from '../game';
import { FAILING_TEST_COLOR } from '../interior/palette';
import { openDefend } from '../defend/store';
import { HudWindow } from './Hud';
import { basename, dirname } from './format';

export const PUZZLE_KIND = {
  'bug-hunt': { name: 'Bug Hunt', icon: '🐞', color: '#ff5d5d', pitch: 'A real-looking bug report. Walk the city, follow the failing test along the tracks and find the station the bug lives in.' },
  'blast-radius': { name: 'Blast Radius', icon: '🎯', color: '#ff3d9a', pitch: 'One file is about to change. Predict every building the change will shake, with a limited number of probes.' },
} as const;

const DIFF_COLOR: Record<PuzzleDifficulty, string> = { easy: '#5be37d', medium: '#ffb020', hard: '#ff5d5d' };

const VERDICT_TEXT: Record<Verdict, string> = {
  exact: 'Found it!',
  function: 'Right function, wrong station. Look at the other stations on the magenta route.',
  file: 'Right building, wrong function. Another floor of this building has the bug.',
  wrong: 'Not in this building. Re-read the report and follow the clues.',
};

export const OBJECTIVE = {
  edit: 'Mark every building whose code must be edited: every file that imports it, tests included.',
  tests: 'Mark every test that must run: tests that use it directly, or through modules that use it (up to 3 steps away).',
} as const;

/** Renders `code` spans inside plain text. */
export function Inline({ text }: { text: string }) {
  const parts = text.split('`');
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <code key={i}>{p}</code> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

function DiffBadge({ d }: { d: PuzzleDifficulty }) {
  return (
    <span className="train-diff" style={{ color: DIFF_COLOR[d], borderColor: DIFF_COLOR[d] }}>
      {d}
    </span>
  );
}

// ------------------------------------------------------------------------------------------------ picker

/** The training grounds: today's puzzle, every puzzle of this city, and the player's private ratings. */
export function TrainingPanel() {
  const open = useApp((s) => s.trainingOpen);
  const training = useApp((s) => s.training);
  const profile = useApp((s) => s.profile);
  const data = useApp((s) => s.data);
  if (!open || !data) return null;
  const key = repoKey(data);
  const daily = training.status === 'ready' ? dailyPuzzle() : null;
  const row = (p: Puzzle) => {
    const rec = profile.played[`${key}/${p.id}`];
    return (
      <button key={p.id} type="button" className="train-row" onClick={() => startPuzzle(p.id)} data-testid={`puzzle-${p.id}`}>
        <DiffBadge d={p.difficulty} />
        <span className="train-title">
          <Inline text={p.title} />
        </span>
        <em>{rec ? `${rec.best} ${starText(rec.best >= 90 ? 3 : rec.best >= 70 ? 2 : rec.best >= 40 ? 1 : 0)}` : 'new'}</em>
      </button>
    );
  };
  return (
    <div className="palette-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeTraining()} data-testid="training">
      <HudWindow
        id="hud-training"
        title="Training grounds"
        hint="puzzles from this city"
        className="train"
        accent="#ff3d9a"
        actions={
          <button type="button" className="hud-icon-btn" onClick={closeTraining} aria-label="Close training">
            ✕
          </button>
        }
        footer={
          <>
            <span>{training.source === 'api' ? 'puzzles mined from the repository history' : 'puzzles generated from this city'}</span>
            <span title="Ratings never leave this browser">🔒 private ratings</span>
          </>
        }
      >
        <div className="train-ratings">
          <span>
            <b>{overallRating(profile)}</b> overall
          </span>
          <span>
            🐞 <b>{profile.ratings['bug-hunt']}</b> bug hunt
          </span>
          <span>
            🎯 <b>{profile.ratings['blast-radius']}</b> blast radius
          </span>
        </div>
        {training.status === 'loading' ? <div className="hud-label">preparing puzzles…</div> : null}
        {training.status === 'error' ? <div className="int-warn">Could not prepare puzzles: {training.error}</div> : null}
        {training.warnings.length ? <div className="int-warn">{training.warnings[0]}</div> : null}
        <button
          type="button"
          className="train-daily train-defend"
          onClick={() => {
            closeTraining();
            openDefend();
          }}
          data-testid="training-defend"
        >
          <span className="hud-label">campaign</span>
          <span className="train-daily__title">🛡 Defend the shop: write tests from cards and catch the goblins</span>
          <span className="hud-label">8 levels · mutation testing, no code to type</span>
        </button>
        {daily ? (
          <button type="button" className="train-daily" onClick={() => startPuzzle(daily.id)} data-testid="daily-puzzle">
            <span className="hud-label">today&apos;s puzzle</span>
            <span className="train-daily__title">
              {PUZZLE_KIND[daily.kind].icon} <Inline text={daily.title} />
            </span>
            <span className="hud-row" style={{ gap: 6 }}>
              <DiffBadge d={daily.difficulty} />
              <span className="hud-label">{PUZZLE_KIND[daily.kind].name}</span>
            </span>
          </button>
        ) : null}
        {(['bug-hunt', 'blast-radius'] as const).map((kind) => {
          const list = training.puzzles.filter((p) => p.kind === kind);
          if (!list.length) return null;
          return (
            <div key={kind} style={{ display: 'grid', gap: 4 }}>
              <span className="hud-label" style={{ color: PUZZLE_KIND[kind].color }}>
                {PUZZLE_KIND[kind].icon} {PUZZLE_KIND[kind].name}
              </span>
              <span className="train-pitch">{PUZZLE_KIND[kind].pitch}</span>
              <div className="train-list">{list.map(row)}</div>
            </div>
          );
        })}
        {training.status === 'ready' && !training.puzzles.length ? <div className="hud-label">This city has no puzzles yet.</div> : null}
      </HudWindow>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ mission

/** The active puzzle: briefing, clues, tools, hints. */
export function MissionPanel() {
  const s = useApp((st) => st.session);
  const data = useApp((st) => st.data);
  const selection = useApp((st) => st.selection);

  useEffect(() => {
    if (s?.puzzle.kind !== 'blast-radius' || s.status !== 'playing') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const b = useApp.getState().selection.building;
      if (e.key === 'm' || e.key === 'M') toggleMark(b);
      else if (e.key === 'p' || e.key === 'P') probe(b);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s?.puzzle.kind, s?.status]);

  if (!s || !data) return null;
  const p = s.puzzle;
  const kind = PUZZLE_KIND[p.kind];
  const done = s.status === 'done';
  return (
    <HudWindow
      id="hud-mission"
      title={kind.name}
      hint={p.difficulty}
      accent={kind.color}
      icon={<span className="mission-icon">{kind.icon}</span>}
      actions={
        <button type="button" className="hud-icon-btn" onClick={endSession} title="Leave the puzzle" aria-label="Leave the puzzle">
          ✕
        </button>
      }
      footer={
        <>
          <span>{p.id}</span>
          <span>{done ? `score ${s.result?.score.score ?? 0}` : 'in progress'}</span>
        </>
      }
    >
      {p.kind === 'bug-hunt' ? <BugBrief s={s} /> : <BlastBrief s={s} selected={selection.building} />}
      {done ? (
        <div className="hud-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="hud-btn hud-btn--primary" onClick={() => useApp.getState().set({ session: { ...s, showResult: true } })}>
            show result
          </button>
          <NextButton />
          <button type="button" className="hud-btn" onClick={endSession}>
            exit training
          </button>
        </div>
      ) : (
        <Hints s={s} />
      )}
    </HudWindow>
  );
}

function NextButton() {
  const next = nextPuzzle();
  if (!next) return null;
  return (
    <button type="button" className="hud-btn" onClick={() => startPuzzle(next.id)} data-testid="next-puzzle">
      next puzzle ›
    </button>
  );
}

function Hints({ s }: { s: PuzzleSession }) {
  const p = s.puzzle;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span className="hud-label">hints cost points</span>
      <div className="hud-wrap">
        {HINTS_FOR[p.kind].map((h) => {
          const used = h !== 'reveal' && s.hints.includes(h);
          const exhausted = h === 'reveal' && p.kind === 'blast-radius' && p.blastRadius.answer.every((id) => s.marks.includes(buildingOf(id)));
          return (
            <button key={h} type="button" className="hud-chip" data-on={used} disabled={used || exhausted} onClick={() => buyHint(h)} data-testid={`hint-${h}`}>
              {HINT_LABELS[h]} <span style={{ opacity: 0.7 }}>−{HINT_COSTS[h]}</span>
            </button>
          );
        })}
        <button type="button" className="hud-chip" onClick={giveUp} data-testid="give-up">
          give up
        </button>
      </div>
    </div>
  );
}

function BugBrief({ s }: { s: PuzzleSession }) {
  const data = useApp((st) => st.data)!;
  const interior = useApp((st) => st.interior);
  if (s.puzzle.kind !== 'bug-hunt') return null;
  const bh = s.puzzle.bugHunt;
  const r = bh.report;
  const left = MAX_GUESSES - s.verdicts.length;
  const last = s.verdicts[s.verdicts.length - 1];
  const answerB = buildingOf(bh.fileId);
  const fnName = bh.detail?.symbols.find((x) => x.id === bh.symbolId)?.name ?? data.symbols.names[data.symbols.ids.indexOf(bh.symbolId)] ?? bh.symbolId;
  return (
    <>
      <div className="bug-report" data-testid="bug-report">
        <b>
          <Inline text={r.title} />
        </b>
        {r.body ? (
          <span>
            <Inline text={r.body} />
          </span>
        ) : null}
        {r.error ? <code className="bug-error">{r.error}</code> : null}
        {r.stack.length ? (
          <div className="bug-stack">
            {r.stack.map((f, i) => (
              <button key={i} type="button" className="bug-frame" disabled={!f.fileId} onClick={() => openFrame(f.fileId, f.line)} data-testid={`frame-${i}`} title={f.fileId ? 'Go there' : 'Outside this repository'}>
                at <b>{f.symbol ?? '?'}</b> ({basename(f.path)}
                {f.line ? `:${f.line}` : ''})
              </button>
            ))}
          </div>
        ) : null}
        {r.failingTest ? (
          <button type="button" className="bug-frame bug-frame--test" disabled={!r.failingTest.fileId} onClick={() => openFrame(r.failingTest!.fileId)} data-testid="failing-test">
            ✗ failing test: <b>{r.failingTest.name}</b>
            {r.failingTest.path ? <span> · {basename(r.failingTest.path)}</span> : null}
          </button>
        ) : null}
      </div>
      {s.status === 'playing' ? (
        <>
          <div className="mission-how">
            Inside the right building, the <span style={{ color: FAILING_TEST_COLOR }}>magenta route</span> on the tracks is where the failing test went (its lines are marked in the
            code gutter). It stopped where the error surfaced: work backwards, select the station you suspect and press <b>accuse</b>.
          </div>
          {s.hints.includes('function') && interior?.building !== answerB ? (
            <div className="int-warn">
              Hint: the bug is in <code>{fnName}</code> ({basename(data.files.paths[answerB])}).
            </div>
          ) : null}
          <div className="hud-row hud-row--between">
            <span className="hud-label">guesses</span>
            <span className="guess-dots" data-testid="guesses-left">
              {Array.from({ length: MAX_GUESSES }, (_, i) => (
                <i key={i} data-used={i < s.verdicts.length} />
              ))}{' '}
              {left} left
            </span>
          </div>
          {last ? (
            <div className={`verdict verdict--${last}`} data-testid="verdict">
              {VERDICT_TEXT[last]}
            </div>
          ) : null}
        </>
      ) : (
        <div className="mission-how">
          {bh.pattern ? <b>{BUG_PATTERN_INFO[bh.pattern].name}: </b> : null}
          <code className="diff-del">− {bh.fix[0].before.trim()}</code>
          <code className="diff-add">+ {bh.fix[0].after.trim()}</code>
        </div>
      )}
    </>
  );
}

function BlastBrief({ s, selected }: { s: PuzzleSession; selected: number }) {
  const data = useApp((st) => st.data)!;
  if (s.puzzle.kind !== 'blast-radius') return null;
  const br = s.puzzle.blastRadius;
  const epi = buildingOf(br.fileId);
  const f = data.files;
  const go = (b: number) => {
    if (useApp.getState().interior) exitBuilding();
    getEngine()?.select(b, { fly: true });
  };
  const districts = s.hints.includes('districts') ? [...new Set(br.answer.map((id) => f.district[buildingOf(id)]))].map((d) => data.districts[d]?.name ?? '?') : null;
  const done = s.status === 'done';
  const score = done ? s.result?.score : undefined;
  return (
    <>
      <div className="bug-report">
        <b>
          <Inline text={br.change} />
        </b>
        <span>{OBJECTIVE[br.question]}</span>
        <button type="button" className="bug-frame" onClick={() => go(epi)} data-testid="epicenter">
          ⚡ epicenter: <b>{basename(f.paths[epi])}</b> <span>· {dirname(f.paths[epi])}</span>
        </button>
      </div>
      {!done ? (
        <div className="mission-how">
          Select a building, press <span className="kbd">P</span> to <b>probe</b> what it depends on, and <span className="kbd">M</span> to <b>mark</b> it as affected. Dependencies are hidden
          until you probe. Neighbours in the same folder are the usual suspects.
        </div>
      ) : null}
      {districts ? (
        <div className="int-warn">
          Hint: the radius reaches {districts.length === 1 ? 'the district' : 'the districts'} <b>{[...new Set(districts)].join(', ')}</b>.
        </div>
      ) : null}
      <div className="hud-row hud-row--between">
        <span className="hud-label">probes</span>
        <span data-testid="probes-left">
          🔍 {probesLeft(s)} of {br.probes} left
        </span>
      </div>
      <div style={{ display: 'grid', gap: 3 }}>
        <span className="hud-label">
          marked · {s.marks.length}
          {done && score && 'hits' in score ? ` · ${(score as { hits: string[] }).hits.length} of ${br.answer.length} right` : ''}
        </span>
        <div className="insp-list" data-testid="marked-list">
          {s.marks.map((b) => (
            <div key={b} className="mark-row" data-active={b === selected}>
              <button type="button" className="insp-link" onClick={() => go(b)} title={f.paths[b]}>
                <i style={{ background: s.revealed.includes(b) ? '#4fd1ff' : done ? (br.answer.includes(f.ids[b]) ? '#5be37d' : '#8a93a6') : '#ffb020' }} />
                <span>{f.paths[b]}</span>
              </button>
              {!done ? (
                <button type="button" className="hud-icon-btn" onClick={() => toggleMark(b)} aria-label={`Unmark ${basename(f.paths[b])}`}>
                  ✕
                </button>
              ) : null}
            </div>
          ))}
          {!s.marks.length ? <span className="hud-label">nothing marked yet</span> : null}
        </div>
      </div>
      {!done ? (
        <button type="button" className="hud-btn hud-btn--primary" onClick={submitBlast} disabled={!s.marks.length} data-testid="submit-blast">
          submit prediction
        </button>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ result

/** End-of-puzzle card: score breakdown, rating change, the lesson, share. */
export function ResultCard() {
  const s = useApp((st) => st.session);
  const data = useApp((st) => st.data);
  const [shared, setShared] = useState<string | null>(null);
  useEffect(() => setShared(null), [s?.puzzle.id, s?.status]);
  if (!s?.result || !s.showResult || !data) return null;
  const p = s.puzzle;
  const { score, delta, first, rating } = s.result;
  const share = () => {
    const text = resultText();
    setShared(text);
    navigator.clipboard?.writeText(text).catch(() => {});
  };
  return (
    <div className="palette-backdrop result-backdrop" data-testid="result">
      <HudWindow
        id="hud-result"
        title={score.headline}
        hint={`${PUZZLE_KIND[p.kind].name} · ${p.difficulty}`}
        className="result"
        accent={score.solved ? '#5be37d' : PUZZLE_KIND[p.kind].color}
        actions={
          <button type="button" className="hud-icon-btn" onClick={closeResult} aria-label="Close result">
            ✕
          </button>
        }
      >
        <div className="result-score">
          <b data-testid="result-score">{score.score}</b>
          <span>/ 100</span>
          <span className="result-stars">{starText(score.stars)}</span>
        </div>
        <div className="result-lines">
          {score.lines.map((l, i) => (
            <Fragment key={i}>
              <span>{l.label}</span>
              <span style={{ color: l.points < 0 ? 'var(--danger)' : undefined }}>
                {l.points > 0 ? '+' : ''}
                {l.points}
              </span>
            </Fragment>
          ))}
        </div>
        <div className="hud-label">
          {first ? (
            <>
              {PUZZLE_KIND[p.kind].name} rating {rating - delta} → <b style={{ color: delta >= 0 ? 'var(--good)' : 'var(--danger)' }}>{rating}</b> ({delta >= 0 ? '+' : ''}
              {delta})
            </>
          ) : (
            'replay: your rating only counts first attempts'
          )}
        </div>
        {p.kind === 'bug-hunt' ? (
          <div className="mission-how">
            {p.bugHunt.pattern ? <b>{BUG_PATTERN_INFO[p.bugHunt.pattern].name} · </b> : null}line {p.bugHunt.line}
            <code className="diff-del">− {p.bugHunt.fix[0].before.trim()}</code>
            <code className="diff-add">+ {p.bugHunt.fix[0].after.trim()}</code>
          </div>
        ) : null}
        <Lesson text={p.lesson} />
        <div className="hud-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="hud-btn hud-btn--primary" onClick={closeResult} data-testid="view-board">
            view the board
          </button>
          <NextButton />
          <button type="button" className="hud-btn" onClick={share} data-testid="share-result">
            share
          </button>
          <button type="button" className="hud-btn" onClick={() => startPuzzle(p.id)}>
            retry
          </button>
        </div>
        {shared ? <textarea className="result-share" readOnly value={shared} rows={5} onFocus={(e) => e.currentTarget.select()} aria-label="Result to share" /> : null}
      </HudWindow>
    </div>
  );
}

function Lesson({ text }: { text: string }): ReactNode {
  if (!text) return null;
  return (
    <div className="result-lesson">
      <span className="hud-label">lesson</span>
      <p>
        <Inline text={text} />
      </p>
    </div>
  );
}
