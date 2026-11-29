import { useEffect, useState, type ReactNode } from 'react';
import { enterBuilding } from '../../app/actions';
import { exitGame, focusBuilding, toggleSound, useGame } from '../../app/siege';
import { useApp } from '../../app/store';
import { functionFor } from '../../siege/board';
import { BUGS, BUG_KINDS, CARDS, PLAN_CARDS, TOWERS, type BugKind } from '../../siege/content';
import { coverageOf, type Defenses } from '../../siege/explain';
import { canPlay } from '../../siege/season';

export function Stars({ value, size = 'md', labels }: { value: readonly boolean[]; size?: 'sm' | 'md' | 'lg'; labels?: string[] }) {
  return (
    <div className={`g-stars g-stars--${size}`}>
      {value.map((on, i) => (
        <div key={i} className="g-star-wrap" style={{ animationDelay: `${0.4 + i * 0.38}s` }}>
          <span className={`g-star ${on ? 'g-star--on' : ''}`} style={{ animationDelay: `${0.4 + i * 0.38}s` }}>
            ★
          </span>
          {labels ? <span className="g-star-label">{labels[i]}</span> : null}
        </div>
      ))}
    </div>
  );
}

export function Meter({ value, tone = 'good', label }: { value: number; tone?: 'good' | 'bad' | 'warn' | 'info'; label?: ReactNode }) {
  return (
    <div className={`g-meter g-meter--${tone}`}>
      <div className="g-meter__fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      {label !== undefined ? <span className="g-meter__label">{label}</span> : null}
    </div>
  );
}

export function Pill({ icon, value, label, tone, testId }: { icon: string; value: ReactNode; label: string; tone?: string; testId?: string }) {
  return (
    <div className={`g-pill ${tone ? `g-pill--${tone}` : ''}`} data-testid={testId}>
      <span className="g-pill__icon">{icon}</span>
      <span className="g-pill__value">{value}</span>
      <span className="g-pill__label">{label}</span>
    </div>
  );
}

export function TopButtons({ onHelp }: { onHelp: () => void }) {
  const sound = useGame((s) => s.sound);
  return (
    <div className="g-top__buttons">
      <button type="button" className="g-icon-btn" onClick={toggleSound} title={sound ? 'Mute' : 'Sound on'} data-testid="game-sound">
        {sound ? '🔊' : '🔇'}
      </button>
      <button type="button" className="g-icon-btn" onClick={onHelp} title="Field guide: every bug and every defense" data-testid="game-help">
        📖
      </button>
      <button type="button" className="g-icon-btn g-icon-btn--close" onClick={exitGame} title="Leave the game (back to the city)" data-testid="game-exit">
        ✕
      </button>
    </div>
  );
}

/** What one file is: its risk, the bugs it breeds, and every defense that protects it. */
export function BuildingCard() {
  const focus = useGame((s) => s.focus);
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const raid = useGame((s) => s.raid);
  const mode = useGame((s) => s.mode);
  const phase = useGame((s) => s.phase);
  if (!board || focus < 0 || phase === 'intro' || phase === 'debrief' || phase === 'over' || phase === 'raid-over') return null;
  const data = board.data;
  const f = data.files;
  const path = f.paths[focus];
  const name = path.slice(path.lastIndexOf('/') + 1);
  const isTH = focus === board.townHall;
  const traits = board.traits.get(focus);
  const risk = board.risk.get(focus);
  const d: Defenses | null = mode === 'siege' && season ? { towers: season.towers, walls: season.walls } : mode === 'raid' && raid ? raid.defense : null;
  const cov = d ? coverageOf(board, d, focus) : null;
  const threats = mode === 'siege' && season ? season.threats.filter((t) => t.building === focus) : [];
  const fn = traits ? functionFor(data, focus, 'flipper') : null;
  const suiteNames = (cov?.suites ?? []).slice(0, 3).map((s) => f.paths[s.host].slice(f.paths[s.host].lastIndexOf('/') + 1));
  const isSuite = board.suites.find((s) => s.host === focus);
  return (
    <div className="g-panel g-card" data-testid="game-building">
      <button type="button" className="g-card__close" onClick={() => focusBuilding(-1)} aria-label="Close">
        ✕
      </button>
      <div className="g-card__title">{isTH ? '🏰 Town Hall' : name}</div>
      <div className="g-card__path">{isTH ? `${path} · production` : path}</div>
      {isTH ? (
        <p className="g-card__text">Every bug that reaches the Town Hall is an incident in production. Only end-to-end sentinels stand here.</p>
      ) : null}
      {isSuite ? (
        <p className="g-card__text">
          A test file that already exists: it fires at bugs in the {isSuite.covers.length} file{isSuite.covers.length === 1 ? '' : 's'} it tests (cyan arcs).
        </p>
      ) : null}
      {traits && risk !== undefined ? (
        <>
          <div className="g-card__row">
            <span>Risk</span>
            <Meter value={risk * 100} tone={risk > 0.66 ? 'bad' : risk > 0.4 ? 'warn' : 'good'} label={Math.round(risk * 100)} />
          </div>
          <div className="g-chips">
            <span className="g-chip">{traits.lang}</span>
            <span className={`g-chip ${traits.dynamic ? 'g-chip--warn' : ''}`}>{traits.dynamic ? 'no static types' : 'typed'}</span>
            <span className="g-chip">complexity {Math.round(traits.complexity)}</span>
            <span className="g-chip">{traits.fanIn} importer{traits.fanIn === 1 ? '' : 's'}</span>
            <span className="g-chip">{Math.round(traits.churn)} lines changed / 90d</span>
          </div>
        </>
      ) : null}
      {threats.length ? (
        <div className="g-card__section">
          <div className="g-card__label">Hatching here at the release</div>
          <div className="g-card__threats">
            {threats.map((t) => (
              <span key={t.id} className="g-threat" title={t.hidden ? 'Unknown: review the file to find out' : `${BUGS[t.kind].name}: ${BUGS[t.kind].counter}`}>
                {t.hidden ? '❔' : BUGS[t.kind].glyph} {t.hidden ? 'unknown' : BUGS[t.kind].short}
                {t.fresh ? <em> fresh</em> : null}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {cov && !isTH ? (
        <div className="g-card__section">
          <div className="g-card__label">Defended by</div>
          <ul className="g-card__list">
            {cov.unit ? <li>🏹 Unit tests{cov.unit.perks.length ? ` + ${cov.unit.perks.map((p) => CARDS[p].glyph).join(' ')}` : ''}</li> : null}
            {cov.integration.map((h) => (
              <li key={h}>💣 Integration test {h === focus ? 'here' : `in ${f.paths[h].slice(f.paths[h].lastIndexOf('/') + 1)}`}</li>
            ))}
            {cov.wall ? <li>🛡️ Type wall</li> : null}
            {suiteNames.length ? <li>🗼 Existing tests: {suiteNames.join(', ')}{cov.suites.length > 3 ? ` +${cov.suites.length - 3}` : ''}</li> : null}
            {!cov.unit && !cov.integration.length && !cov.wall && !cov.suites.length ? <li className="g-bad">Nothing. Bugs born here walk out freely.</li> : null}
          </ul>
        </div>
      ) : null}
      {!isTH && !isSuite ? (
        <button type="button" className="g-btn g-btn--blue g-btn--sm" onClick={() => void enterBuilding(focus, fn ? { line: fn.start } : {})} data-testid="game-inspect">
          🔎 Inspect the code{fn ? ` (${fn.name})` : ''}
        </button>
      ) : null}
    </div>
  );
}

/** Follows the cursor while a card or troop is armed: what a tap here would do. */
export function HoverHint() {
  const hover = useApp((s) => s.hover);
  const armed = useGame((s) => s.armed);
  const troop = useGame((s) => s.troop);
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const phase = useGame((s) => s.phase);
  const live = useGame((s) => s.live);
  if (!board || !hover || hover.building < 0 || (!armed && !troop)) return null;
  const b = hover.building;
  const name = board.data.files.paths[b].slice(board.data.files.paths[b].lastIndexOf('/') + 1);
  let text: string;
  let ok = true;
  if (troop) {
    ok = board.inFront.includes(b);
    text = ok ? `${BUGS[troop].glyph} Send a ${BUGS[troop].short} into ${name}` : `${name} is outside the district`;
  } else if (armed === 'hotfix') {
    text = '⚡ Tap a bug to hotfix it';
  } else if (armed && season) {
    const err = canPlay(board, season, armed, b, phase === 'release' ? (live?.budget ?? 0) : season.days, phase === 'release');
    ok = !err;
    text = err ?? `${CARDS[armed].glyph} ${CARDS[armed].name} → ${name}`;
  } else return null;
  return (
    <div className={`g-hint ${ok ? '' : 'g-hint--bad'}`} style={{ left: hover.x + 18, top: hover.y + 14 }}>
      {text}
    </div>
  );
}

export function BannerCard() {
  const banner = useGame((s) => s.banner);
  const set = useGame((s) => s.set);
  useEffect(() => {
    if (!banner) return;
    const id = banner.id;
    const t = setTimeout(() => {
      if (useGame.getState().banner?.id === id) set({ banner: null });
    }, 9000);
    return () => clearTimeout(t);
  }, [banner, set]);
  if (!banner) return null;
  return (
    <div key={banner.id} className={`g-banner g-banner--${banner.tone}`} onClick={() => set({ banner: null })} data-testid="game-banner">
      <div className="g-banner__glyph">{banner.glyph}</div>
      <div>
        <div className="g-banner__title">{banner.title}</div>
        <div className="g-banner__text">{banner.text}</div>
      </div>
    </div>
  );
}

export function ToastLine() {
  const toast = useGame((s) => s.toast);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`g-toast g-toast--${toast.tone}`} data-testid="game-toast">
      {toast.text}
    </div>
  );
}

/** The field guide: every bug, the real bug it stands for, and every defense with the lesson behind it. */
export function FieldGuide({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'bugs' | 'defenses'>('bugs');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="g-modal-wrap" onClick={onClose}>
      <div className="g-modal g-guide" onClick={(e) => e.stopPropagation()} data-testid="game-guide">
        <div className="g-modal__title">📖 Field guide</div>
        <div className="g-tabs">
          <button type="button" className={`g-tab ${tab === 'bugs' ? 'g-tab--on' : ''}`} onClick={() => setTab('bugs')}>
            Bugs
          </button>
          <button type="button" className={`g-tab ${tab === 'defenses' ? 'g-tab--on' : ''}`} onClick={() => setTab('defenses')}>
            Defenses
          </button>
        </div>
        {tab === 'bugs' ? (
          <div className="g-guide__grid">
            {BUG_KINDS.map((k) => (
              <BugEntry key={k} kind={k} />
            ))}
          </div>
        ) : (
          <div className="g-guide__grid">
            {[...PLAN_CARDS, 'hotfix' as const].map((c) => (
              <div key={c} className="g-entry">
                <div className="g-entry__head">
                  <span className="g-entry__glyph" style={{ background: CARDS[c].color }}>
                    {CARDS[c].glyph}
                  </span>
                  <div>
                    <div className="g-entry__name">{CARDS[c].name}</div>
                    <div className="g-entry__meta">
                      {c === 'hotfix' ? `${CARDS[c].cost} on-call point` : `${CARDS[c].cost} dev-day${CARDS[c].cost === 1 ? '' : 's'}`}
                      {c === 'unit' || c === 'integration' || c === 'e2e' ? ` · ${TOWERS[c].damage} damage every ${TOWERS[c].every}s` : ''}
                    </div>
                  </div>
                </div>
                <p>{CARDS[c].does}</p>
                <p className="g-entry__lesson">💡 {CARDS[c].lesson}</p>
              </div>
            ))}
          </div>
        )}
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--green" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

function BugEntry({ kind }: { kind: BugKind }) {
  const b = BUGS[kind];
  return (
    <div className="g-entry">
      <div className="g-entry__head">
        <span className="g-entry__glyph" style={{ background: b.color }}>
          {b.glyph}
        </span>
        <div>
          <div className="g-entry__name">{b.name}</div>
          <div className="g-entry__meta">
            {b.hp} HP · speed {b.speed} · −{b.damage}% uptime
          </div>
        </div>
      </div>
      <p>
        <b>{b.bug}.</b> <code>{b.example}</code>
      </p>
      <p>
        <b>Hatches in:</b> {b.habitat}. <b>Counter:</b> {b.counter}.
      </p>
      <p className="g-entry__lesson">💡 {b.lesson}</p>
    </div>
  );
}
