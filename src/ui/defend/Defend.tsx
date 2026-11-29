import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { stationTargets, type LevelShape } from '../../defend/shape';
import { testFile, type Evaluation, type TrainReport } from '../../defend/engine';
import { LEVELS, levelById } from '../../defend/levels';
import {
  addTrain,
  closeDefend,
  copyOutput,
  draftTrain,
  levelShape,
  nextLevel,
  pickCard,
  removeTrain,
  runTrains,
  selectTrain,
  setCheck,
  setExpected,
  starsOf,
  startLevel,
  toCampaign,
  unlocked,
  useDefend,
  type Stars,
} from '../../defend/store';
import type { Level, Train, Value } from '../../defend/types';
import { layoutTracks, stationsOnLines } from '../../interior/tracks';
import { TracksCode, type TracksOverlay } from '../interior/TracksCode';

const STAR_INFO = [
  { icon: '🛡', label: 'Defended', what: 'every goblin caught' },
  { icon: '🚂', label: 'Full network', what: 'every station visited' },
  { icon: '🎯', label: 'Sharp', what: '' },
];
const third = (level: Level) => (level.bug ? 'the real bug found' : `within ${level.budget} trains, no false alarms`);
const TRAIN_COLOR = '#7fd4ff';

const show = (v: Value): string => (typeof v === 'string' ? `"${v}"` : JSON.stringify(v));

function StarRow({ stars, level }: { stars: Stars; level: Level }) {
  return (
    <div className="df-stars" data-testid="stars" data-count={stars.filter(Boolean).length}>
      {STAR_INFO.map((s, i) => (
        <span key={s.label} data-on={stars[i]} title={`${s.label}: ${i === 2 ? third(level) : s.what}`}>
          <b>{s.icon}</b>
          <em>{s.label}</em>
        </span>
      ))}
    </div>
  );
}

/** Defend: a campaign of small shop functions. Build test trains from cards; hidden goblins (mutants) try to slip past. */
export function Defend() {
  const open = useDefend((s) => s.open);
  const levelId = useDefend((s) => s.levelId);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && t.tagName === 'INPUT')) return;
      if (useDefend.getState().levelId) toCampaign();
      else closeDefend();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  const level = levelId ? levelById(levelId) : undefined;
  return <div className="defend" data-testid="defend">{level ? <LevelScreen level={level} /> : <Campaign />}</div>;
}

function Campaign() {
  const progress = useDefend((s) => s.progress);
  const chapters = [...new Set(LEVELS.map((l) => l.chapter))];
  const total = Object.values(progress).reduce((n, s) => n + s.filter(Boolean).length, 0);
  return (
    <div className="df-campaign">
      <header className="df-bar">
        <b className="df-title">🛡 Defend the shop</b>
        <span className="df-sub">Write tests without writing code: put inputs on a train, say what must come out, and catch the goblins hiding in the code.</span>
        <span className="df-total">
          {total} / {LEVELS.length * 3} ★
        </span>
        <button type="button" className="hud-btn" onClick={closeDefend} data-testid="defend-close">
          ✕ back to the city
        </button>
      </header>
      <div className="df-chapters">
        {chapters.map((ch) => (
          <section key={ch} className="df-chapter">
            <h3>Chapter {ch}</h3>
            <div className="df-levels">
              {LEVELS.map((l, i) => ({ l, i }))
                .filter(({ l }) => l.chapter === ch)
                .map(({ l, i }) => {
                  const open = unlocked(i, progress);
                  const stars = progress[l.id] ?? [false, false, false];
                  return (
                    <button key={l.id} type="button" className="df-level" disabled={!open} onClick={() => startLevel(l.id)} data-testid={`defend-level-${l.id}`}>
                      <span className="df-level__no">{i + 1}</span>
                      <b>{l.title}</b>
                      <code>{l.fn}()</code>
                      <span className="df-level__meta">
                        {l.mutants.length} goblins{l.bug ? ' · 🐛 a real bug' : ''}
                      </span>
                      <span className="df-level__stars">{open ? stars.map((s, k) => <i key={k} data-on={s}>★</i>) : '🔒'}</span>
                    </button>
                  );
                })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function useShape(level: Level): LevelShape | null {
  const [shape, setShape] = useState<LevelShape | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    levelShape(level).then(
      (s) => live && setShape(s),
      (e: unknown) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [level]);
  if (error) throw new Error(error);
  return shape?.compiled.level.id === level.id ? shape : null;
}

function LevelScreen({ level }: { level: Level }) {
  const shape = useShape(level);
  const st = useDefend();
  const { trains, result, ran, selected } = st;
  const stale = !!result && ran !== trains.length;
  const ev = result && !stale ? result : null;
  const best = st.progress[level.id] ?? [false, false, false];
  const stars = ev && shape ? starsOf(level, shape, ev, trains.length) : null;
  const next = nextLevel();
  const index = LEVELS.findIndex((l) => l.id === level.id);

  return (
    <div className="df-level-screen">
      <header className="df-bar">
        <button type="button" className="hud-btn" onClick={toCampaign} data-testid="defend-back">
          ◂ campaign <span className="kbd">Esc</span>
        </button>
        <div className="df-head">
          <span className="df-sub">
            Level {index + 1} · chapter {level.chapter}
          </span>
          <b className="df-title">{level.title}</b>
        </div>
        <StarRow stars={best} level={level} />
        <button type="button" className="hud-icon-btn" onClick={closeDefend} aria-label="Close Defend" title="Back to the city">
          ✕
        </button>
      </header>
      <div className="df-body">
        <aside className="df-left">
          <section className="df-card">
            <h4>The spec</h4>
            <ul className="df-spec">
              {level.spec.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <p className="df-note">Work out what must come out from these rules, not from the code: the code may be wrong.</p>
          </section>
          <Goblins level={level} ev={ev} />
        </aside>
        <main className="df-main">
          {shape ? <LevelTracks level={level} shape={shape} ev={ev} selected={selected} /> : <div className="interior-msg">reading the code…</div>}
        </main>
        <aside className="df-right">
          <Builder level={level} shape={shape} />
          <section className="df-card">
            <h4>
              Trains <span className="df-note">({trains.length} · par {level.budget})</span>
            </h4>
            {trains.length ? (
              <ol className="df-trains" data-testid="train-list">
                {trains.map((t, i) => (
                  <TrainRow key={i} level={level} t={t} i={i} report={ev?.trains[i]} selected={selected === i} />
                ))}
              </ol>
            ) : (
              <p className="df-note">No trains yet: pick a card for every input, say what must come out, add the train.</p>
            )}
            <button type="button" className="hud-btn hud-btn--primary df-run" disabled={!trains.length || !shape} onClick={runTrains} data-testid="run-trains">
              ▶ run the trains{stale ? ' again' : ''}
            </button>
            {stale ? <p className="df-note">The trains changed since the last run.</p> : null}
          </section>
          {ev && stars ? (
            <section className="df-card df-result" data-testid="defend-result">
              <h4>{stars.every(Boolean) ? 'Perfect defence!' : stars[0] ? 'The shop is safe' : 'Goblins got through'}</h4>
              <StarRow stars={stars} level={level} />
              <ul className="df-star-notes">
                <li data-on={stars[0]}>🛡 {ev.goblins.filter((g) => g.caughtBy.length).length} of {ev.goblins.length} goblins caught</li>
                <li data-on={stars[1]}>
                  🚂 {stationTargets(shape!).filter((t) => (ev.hits[t.line - 1] ?? 0) > 0).length} of {stationTargets(shape!).length} stations visited
                </li>
                <li data-on={stars[2]}>
                  🎯 {level.bug ? (ev.bugFound ? 'you caught the real bug' : 'the real bug is still in the code') : `${trains.length} trains (par ${level.budget}) · ${ev.falseAlarms} false alarm${ev.falseAlarms === 1 ? '' : 's'}`}
                </li>
              </ul>
              {stars[0] ? <p className="df-lesson">{level.lesson}</p> : null}
              <div className="hud-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="hud-btn" onClick={() => st.set({ showFile: !st.showFile })} data-testid="show-test-file">
                  {st.showFile ? 'hide' : 'show'} the test file
                </button>
                {next && stars.some(Boolean) ? (
                  <button type="button" className="hud-btn hud-btn--primary" onClick={() => startLevel(next)} data-testid="next-level">
                    next level ›
                  </button>
                ) : null}
              </div>
              {st.showFile ? (
                <pre className="df-file" data-testid="test-file">
                  {testFile(level, trains)}
                </pre>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Goblins({ level, ev }: { level: Level; ev: Evaluation | null }) {
  return (
    <section className="df-card" data-testid="goblins">
      <h4>Goblins</h4>
      {!ev ? (
        <p className="df-note">
          {level.mutants.length} goblins hide in this code. Each one changes a single line. A goblin is caught when one of your trains, with a correct expectation, fails because of it.
        </p>
      ) : (
        <ul className="df-goblins">
          {ev.goblins.map((g) => (
            <li key={g.mutant.id} data-caught={g.caughtBy.length > 0} data-testid={`goblin-${g.mutant.id}`}>
              <b>{g.caughtBy.length ? '💥' : '👺'}</b>
              <span>
                line {g.mutant.line}: {g.caughtBy.length ? g.mutant.label : g.reached ? 'ran past your trains unnoticed' : 'no train went near it'}
                <em>{g.caughtBy.length ? `caught by train ${g.caughtBy.map((i) => i + 1).join(', ')}` : g.mutant.hint}</em>
              </span>
            </li>
          ))}
        </ul>
      )}
      {level.bug ? (
        <p className={`df-bug ${ev?.bugFound ? 'df-bug--found' : ''}`} data-testid="real-bug">
          {ev?.bugFound ? `🐛 Real bug found! ${level.bug.label}.` : '🐛 This code ships with a real bug. Catch it with a train whose expectation comes from the spec.'}
        </p>
      ) : null}
    </section>
  );
}

function LevelTracks({ level, shape, ev, selected }: { level: Level; shape: LevelShape; ev: Evaluation | null; selected: number | null }) {
  const train = ev && selected !== null ? ev.trains[selected] : null;
  const hits = train ? train.shipped.hits : ev?.hits;
  const layout = useMemo(() => layoutTracks(shape.symbol, hits ?? undefined), [shape, hits]);
  const overlay = useMemo<TracksOverlay>(() => {
    const o: TracksOverlay = {};
    if (hits) o.hits = hits;
    if (train) {
      const lines = train.shipped.hits.flatMap((h, i) => (h ? [i + 1] : []));
      o.route = { stations: stationsOnLines(layout, lines), color: TRAIN_COLOR };
    }
    if (ev) {
      const markers = new Map<number, ReactNode>();
      for (const g of ev.goblins) {
        const prev = markers.get(g.mutant.line);
        const mark = (
          <span key={g.mutant.id} className="df-goblin" data-caught={g.caughtBy.length > 0} title={`${g.mutant.label}${g.caughtBy.length ? ` · caught by train ${g.caughtBy.map((i) => i + 1).join(', ')}` : ` · escaped: ${g.mutant.hint}`}`}>
            {g.caughtBy.length ? '💥' : '👺'}
          </span>
        );
        markers.set(g.mutant.line, prev ? [prev, mark] : mark);
      }
      o.markers = markers;
      if (ev.bugFound && level.bug) o.bug = { node: null, line: level.bug.line };
    }
    return o;
  }, [hits, train, ev, layout, level]);
  return (
    <>
      <div className="floor-head">
        <b>{level.fn}()</b>
        <span>
          {shape.symbol.complexity} paths · {stationTargets(shape).length} stations ·{' '}
          {ev ? (train ? `showing train ${selected! + 1}` : 'all trains · gold = ran, dotted = no train went there') : 'run the trains to light up the tracks'}
        </span>
      </div>
      <TracksCode layout={layout} source={shape.source} overlay={overlay} selected={null} testId="defend-tracks" />
    </>
  );
}

function Builder({ level, shape }: { level: Level; shape: LevelShape | null }) {
  const draft = useDefend((s) => s.draft);
  const ready = draftTrain(level, draft) !== null;
  const cardsChosen = draft.cards.every((c) => c !== null);
  return (
    <section className="df-card" data-testid="builder">
      <h4>Build a train</h4>
      {level.params.map((p, pi) => (
        <div key={p.name} className="df-param">
          <span className="hud-label">{p.name}</span>
          <div className="hud-wrap">
            {p.cards.map((c, ci) => (
              <button key={c.label} type="button" className="hud-chip df-cardchip" data-on={draft.cards[pi] === ci} onClick={() => pickCard(pi, ci)} data-testid={`card-${pi}-${ci}`} title={JSON.stringify(c.value)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="df-param">
        <span className="hud-label">at the end of the line, expect</span>
        <div className="df-check">
          <button type="button" className="hud-chip" data-on={draft.check === 'returns'} onClick={() => setCheck('returns')} data-testid="check-returns">
            it returns
          </button>
          <input
            className="hud-input"
            value={draft.text}
            onChange={(e) => setExpected(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addTrain();
            }}
            placeholder={level.output === 'number' ? 'a number, e.g. 4.95' : level.output === 'boolean' ? 'true or false' : 'a word, e.g. silver'}
            disabled={draft.check === 'throws'}
            aria-label="Expected value"
            data-testid="expected-input"
          />
          <button type="button" className="hud-chip" data-on={draft.check === 'throws'} onClick={() => setCheck('throws')} data-testid="check-throws">
            it throws
          </button>
        </div>
        <button type="button" className="df-copy" disabled={!cardsChosen || !shape} onClick={copyOutput} data-testid="copy-output" title="Fills in whatever the code returns now. Fast, but it approves the code even where it is wrong.">
          copy what the code returns (snapshot)
        </button>
        {draft.snapshot ? <span className="df-warn">Snapshot: this expectation came from the code, not from the spec.</span> : null}
      </div>
      <button type="button" className="hud-btn hud-btn--primary" disabled={!ready} onClick={addTrain} data-testid="add-train">
        + add train
      </button>
    </section>
  );
}

function TrainRow({ level, t, i, report, selected }: { level: Level; t: Train; i: number; report: TrainReport | undefined; selected: boolean }) {
  const label = t.cards.map((k, p) => level.params[p].cards[k].label).join(' · ');
  const expect = t.check.kind === 'throws' ? 'throws' : show(t.check.value);
  return (
    <li className="df-train" data-selected={selected || undefined} data-testid={`train-${i}`}>
      <button type="button" className="df-train__main" onClick={() => selectTrain(selected ? null : i)} title="Show this train's route on the tracks">
        <span className="df-train__no">{i + 1}</span>
        <span className="df-train__label">
          {label} → <b>{expect}</b>
          {t.snapshot ? <em className="df-warn"> snapshot</em> : null}
        </span>
        {report ? (
          <span className="df-train__res">
            {!report.trusted ? (
              <em className="df-alarm" title="This expectation disagrees with the spec: the test fails on correct code.">⚠ false alarm</em>
            ) : report.caughtBug ? (
              <em className="df-found">🐛 bug!</em>
            ) : (
              <em>{report.caught.length ? `💥 ${report.caught.length}` : '·'}</em>
            )}
          </span>
        ) : null}
      </button>
      <button type="button" className="hud-icon-btn" onClick={() => removeTrain(i)} aria-label={`Remove train ${i + 1}`}>
        ✕
      </button>
    </li>
  );
}
