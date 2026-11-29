import { useMemo, useState } from 'react';
import { enterBuilding } from '../../app/actions';
import {
  armCard,
  chooseFront,
  continueSeason,
  focusBuilding,
  newSeasonSameCity,
  openRaid,
  exitGame,
  seasonPlan,
  setSpeed,
  setVeteran,
  shipTicket,
  skipBattle,
  startRelease,
  startSeason,
  togglePause,
  undoMove,
  useGame,
} from '../../app/siege';
import { fileName, functionFor } from '../../siege/board';
import { BUGS, CARDS, LIVE_CARDS, PLAN_CARDS, SHIP_MODES, type CardId, type ShipMode } from '../../siege/content';
import { whyEscaped } from '../../siege/explain';
import { allowedKinds, canShip, cardUnlocked, caughtTotal, seasonScore, seasonStars, threatSummary } from '../../siege/season';
import { Meter, Pill, Stars, TopButtons } from './parts';

export function SiegeTop({ onHelp }: { onHelp: () => void }) {
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const phase = useGame((s) => s.phase);
  const live = useGame((s) => s.live);
  const hits = useGame((s) => s.hits);
  if (!board || !season) return null;
  const releasing = phase === 'release';
  const uptime = Math.max(0, season.uptime - (releasing ? (live?.uptimeLost ?? 0) : 0));
  return (
    <div className="g-top" data-testid="game-top">
      <div className="g-top__title">
        <span className="g-mode">⚔ Siege</span>
        <span className="g-front">{board.frontName}</span>
        <div className="g-pips" title={`Sprint ${season.sprint} of ${season.sprints}`}>
          {Array.from({ length: season.sprints }, (_, i) => {
            const rep = season.reports[i];
            const cls = rep ? (rep.result.escaped.length ? 'g-pip--hurt' : 'g-pip--clean') : i + 1 === season.sprint ? 'g-pip--now' : '';
            return <span key={i} className={`g-pip ${cls}`} />;
          })}
        </div>
      </div>
      <div className="g-top__res">
        {releasing ? (
          <Pill icon="⚡" value={live?.budget ?? 0} label="on-call" tone="gold" testId="game-oncall" />
        ) : (
          <Pill icon="⏱" value={season.days} label={`dev-day${season.days === 1 ? '' : 's'}`} tone="blue" testId="game-days" />
        )}
        <div className="g-pill g-pill--wide" data-testid="game-uptime" key={hits}>
          <span className={`g-pill__icon ${hits ? 'g-heart-hit' : ''}`}>❤</span>
          <Meter value={uptime} tone={uptime >= 75 ? 'good' : uptime >= 40 ? 'warn' : 'bad'} label={`${Math.round(uptime)}% uptime`} />
        </div>
        <Pill icon="👥" value={season.users.toLocaleString()} label="users" tone="purple" />
      </div>
      <TopButtons onHelp={onHelp} />
    </div>
  );
}

export function SiegeHud() {
  const phase = useGame((s) => s.phase);
  return (
    <>
      {phase === 'intro' ? <SiegeIntro /> : null}
      {phase === 'plan' ? (
        <>
          <Intel />
          <CardBar />
        </>
      ) : null}
      {phase === 'release' ? <LiveBar /> : null}
      {phase === 'debrief' ? <Debrief /> : null}
      {phase === 'over' ? <SeasonEnd /> : null}
    </>
  );
}

function SiegeIntro() {
  const board = useGame((s) => s.board);
  const fronts = useGame((s) => s.fronts);
  const veteran = useGame((s) => s.veteran);
  const records = useGame((s) => s.records);
  const season = useGame((s) => s.season);
  if (!board || !season) return null;
  const key = `${board.data.repo.owner}/${board.data.repo.name}`;
  const rec = records[key]?.siege;
  return (
    <div className="g-modal-wrap">
      <div className="g-modal g-intro" data-testid="siege-intro">
        <div className="g-modal__kicker">{board.data.repo.owner}/{board.data.repo.name}</div>
        <div className="g-modal__title">⚔ Siege</div>
        <p className="g-lead">Every release, bugs hatch in your riskiest code and march on production. Spend your sprint wisely.</p>
        <ol className="g-steps">
          <li>
            <span>🗺️</span> <b>Read the threats.</b> Red badges show what will hatch where; red roads show where it will walk.
          </li>
          <li>
            <span>🏹</span> <b>Plan the sprint.</b> Pick a card, tap a file: tests, type walls, refactors. Ship the roadmap too.
          </li>
          <li>
            <span>🌙</span> <b>Release.</b> Night falls and the bugs move. Hotfix the ones that slip through with ⚡ on-call points.
          </li>
          <li>
            <span>🔎</span> <b>Learn.</b> Every bug that escapes points at the real file and function, and at the defense that would have stopped it.
          </li>
        </ol>
        <div className="g-intro__row">
          <div className="g-label">Front</div>
          <div className="g-fronts">
            {fronts.map((f) => (
              <button key={f.district} type="button" className={`g-front-btn ${f.district === board.front ? 'g-front-btn--on' : ''}`} onClick={() => chooseFront(f.district)} title={`${f.files} files`}>
                <span>{f.name}</span>
                <small>risk {Math.round(f.risk * 100)} · {f.files} files</small>
              </button>
            ))}
          </div>
        </div>
        <div className="g-intro__row">
          <div className="g-label">Difficulty</div>
          <div className="g-seg">
            <button type="button" className={`g-seg__btn ${!veteran ? 'g-seg__btn--on' : ''}`} onClick={() => setVeteran(false)}>
              🎓 Campaign <small>one new bug per sprint</small>
            </button>
            <button type="button" className={`g-seg__btn ${veteran ? 'g-seg__btn--on' : ''}`} onClick={() => setVeteran(true)}>
              💀 Veteran <small>everything, from day one</small>
            </button>
          </div>
        </div>
        {rec ? (
          <div className="g-record">
            Best here: <Stars value={[rec.stars >= 1, rec.stars >= 2, rec.stars >= 3]} size="sm" /> · {rec.score.toLocaleString()} points · {rec.seasons} season{rec.seasons === 1 ? '' : 's'}
          </div>
        ) : null}
        {!board.candidates.length ? <p className="g-escape__why">This repository has no source files to defend: Siege needs code, not only docs or config.</p> : null}
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--gray" onClick={exitGame}>
            Back to the city
          </button>
          <button type="button" className="g-btn g-btn--green g-btn--lg" onClick={startSeason} disabled={!board.candidates.length} data-testid="siege-start">
            Start the season ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function Intel() {
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const forecast = useGame((s) => s.forecast);
  const focus = useGame((s) => s.focus);
  const [open, setOpen] = useState<number | null>(null);
  const groups = useMemo(() => {
    if (!season) return [];
    const by = new Map<number, typeof season.threats>();
    for (const t of season.threats) by.set(t.building, [...(by.get(t.building) ?? []), t]);
    return [...by.entries()].map(([b, list]) => ({ b, list, danger: list.reduce((s, t) => s + (t.hidden ? 4 : BUGS[t.kind].damage), 0) })).sort((a, c) => c.danger - a.danger);
  }, [season]);
  if (!board || !season) return null;
  const caught = new Set(forecast?.caught_ids ?? []);
  const tickets = season.tickets.filter((t) => t.sprint <= season.sprint);
  const kinds = allowedKinds(season);
  return (
    <div className="g-panel g-intel" data-testid="siege-intel">
      <div className="g-panel__title">
        <span>🌙 Release {season.sprint}</span>
        <small>{season.threats.length} bugs incoming</small>
      </div>
      <div className="g-intel__kinds" title="Bug kinds in play this sprint">
        {kinds.map((k) => (
          <span key={k} className="g-kind" style={{ borderColor: BUGS[k].color }} title={`${BUGS[k].name}: ${BUGS[k].counter}`}>
            {BUGS[k].glyph}
          </span>
        ))}
      </div>
      <div className="g-intel__list">
        {groups.map(({ b, list }) => {
          const visible = list.filter((t) => !t.hidden);
          const stopped = visible.filter((t) => caught.has(t.id)).length;
          const state = !visible.length ? 'hidden' : stopped === visible.length ? 'ok' : stopped ? 'partial' : 'open';
          return (
            <button key={b} type="button" className={`g-threat-row g-threat-row--${state} ${focus === b ? 'g-threat-row--on' : ''}`} onClick={() => focusBuilding(b, true)}>
              <span className="g-threat-row__glyphs">
                {threatSummary(list).map(({ kind, count }) => (
                  <span key={kind}>
                    {kind === '?' ? '❔' : BUGS[kind].glyph}
                    {count > 1 ? <sub>×{count}</sub> : null}
                  </span>
                ))}
              </span>
              <span className="g-threat-row__file">{fileName(board.data, b)}</span>
              <span className="g-threat-row__state">{state === 'ok' ? '✓' : state === 'partial' ? '◐' : state === 'hidden' ? '?' : '⚠'}</span>
            </button>
          );
        })}
      </div>
      <div className="g-panel__title g-panel__title--sub">
        <span>📦 Roadmap</span>
        <small>
          {season.tickets.filter((t) => t.shipped).length}/{season.tickets.length} shipped
        </small>
      </div>
      {tickets.map((t) => (
        <div key={t.id} className={`g-ticket ${t.shipped ? 'g-ticket--done' : ''}`} data-testid="siege-ticket">
          <div className="g-ticket__title">{t.title}</div>
          <div className="g-ticket__meta">
            {t.buildings.map((b) => fileName(board.data, b)).join(', ')} · +{t.users.toLocaleString()} users
          </div>
          {t.shipped ? (
            <div className="g-ticket__shipped">
              {SHIP_MODES[t.shipped].glyph} shipped {SHIP_MODES[t.shipped].name.toLowerCase()}
            </div>
          ) : open === t.id ? (
            <div className="g-ship">
              {(Object.keys(SHIP_MODES) as ShipMode[]).map((m) => {
                const err = canShip(season, t.id, m);
                return (
                  <button key={m} type="button" className={`g-ship__btn g-ship__btn--${m}`} disabled={!!err} title={err ?? SHIP_MODES[m].does} onClick={() => shipTicket(t.id, m)} data-testid={`ship-${m}`}>
                    <span>
                      {SHIP_MODES[m].glyph} {SHIP_MODES[m].name}
                    </span>
                    <small>
                      ⏱{SHIP_MODES[m].cost} · {SHIP_MODES[m].does}
                    </small>
                  </button>
                );
              })}
            </div>
          ) : (
            <button type="button" className="g-btn g-btn--orange g-btn--sm" onClick={() => setOpen(t.id)} data-testid="siege-ship">
              Ship it…
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function CardBar() {
  const season = useGame((s) => s.season);
  const armed = useGame((s) => s.armed);
  const forecast = useGame((s) => s.forecast);
  const undo = useGame((s) => s.undo);
  if (!season) return null;
  return (
    <div className="g-bottom" data-testid="siege-cards">
      <div className="g-cards">
        {PLAN_CARDS.map((id, i) => (
          <Card key={id} id={id} locked={!cardUnlocked(season, id)} poor={season.days < CARDS[id].cost} armed={armed === id} unit="⏱" hotkey={i + 1} />
        ))}
        <button type="button" className="g-undo" onClick={undoMove} disabled={!undo.length} title="Undo the last move">
          ↶<small>undo</small>
        </button>
      </div>
      <div className="g-release">
        {forecast ? (
          <div className="g-forecast" data-testid="siege-forecast" title="What the next release would do with your current defenses (known bugs only)">
            <span className="g-ok">✓ {forecast.caught}</span>
            <span className="g-bad">✗ {forecast.escaped}</span>
            {forecast.hidden ? <span className="g-muted">? {forecast.hidden}</span> : null}
            <span className={forecast.uptimeLost ? 'g-bad' : 'g-ok'}>−{forecast.uptimeLost}% uptime</span>
          </div>
        ) : null}
        <button type="button" className="g-btn g-btn--red g-btn--xl g-pulse" onClick={startRelease} data-testid="siege-release">
          🌙 Release!
        </button>
      </div>
    </div>
  );
}

function Card({ id, locked, poor, armed, unit, hotkey }: { id: CardId; locked: boolean; poor: boolean; armed: boolean; unit: string; hotkey?: number }) {
  const c = CARDS[id];
  return (
    <button
      type="button"
      className={`g-cardbtn ${armed ? 'g-cardbtn--armed' : ''} ${locked ? 'g-cardbtn--locked' : ''} ${poor && !locked ? 'g-cardbtn--poor' : ''}`}
      style={{ ['--card' as string]: c.color }}
      disabled={locked}
      onClick={() => armCard(id)}
      title={locked ? `Unlocks in sprint ${c.unlock}` : `${c.name}: ${c.does}\n💡 ${c.lesson}`}
      data-testid={`card-${id}`}
    >
      {hotkey && !locked ? <span className="g-cardbtn__key">{hotkey}</span> : null}
      <span className="g-cardbtn__glyph">{locked ? '🔒' : c.glyph}</span>
      <span className="g-cardbtn__name">{c.name}</span>
      <span className="g-cardbtn__cost">
        {unit}
        {c.cost}
      </span>
    </button>
  );
}

function LiveBar() {
  const season = useGame((s) => s.season);
  const armed = useGame((s) => s.armed);
  const live = useGame((s) => s.live);
  const speed = useGame((s) => s.speed);
  const paused = useGame((s) => s.paused);
  if (!season || !live) return null;
  return (
    <div className="g-bottom g-bottom--live" data-testid="siege-live">
      <div className="g-live-stats">
        <span className="g-ok">✓ {live.caught} stopped</span>
        <span className="g-bad">✗ {live.escaped} in production</span>
        <span className="g-muted">{live.left} on the way</span>
      </div>
      <div className="g-cards">
        {LIVE_CARDS.map((id, i) => (
          <Card key={id} id={id} locked={!cardUnlocked(season, id)} poor={live.budget < CARDS[id].cost} armed={armed === id} unit="⚡" hotkey={i + 1} />
        ))}
      </div>
      <div className="g-speed">
        {([1, 2, 4] as const).map((s) => (
          <button key={s} type="button" className={`g-speed__btn ${speed === s ? 'g-speed__btn--on' : ''}`} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
        <button type="button" className="g-speed__btn" onClick={togglePause} title="Pause" data-testid="siege-pause">
          {paused ? '▶' : '⏸'}
        </button>
        <button type="button" className="g-speed__btn" onClick={skipBattle} title="Skip to the end" data-testid="siege-skip">
          ⏭
        </button>
      </div>
    </div>
  );
}

function Debrief() {
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const report = useGame((s) => s.report);
  if (!board || !season || !report) return null;
  const r = report.result;
  const clean = r.escaped.length === 0;
  const last = season.sprint >= season.sprints;
  const d = { towers: season.towers, walls: season.walls };
  const top = r.kills
    .slice()
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  return (
    <div className="g-modal-wrap">
      <div className="g-modal g-debrief" data-testid="siege-debrief">
        <div className="g-modal__kicker">
          Release {report.sprint} of {season.sprints}
        </div>
        <div className="g-modal__title">{clean ? '🎉 Clean release!' : `🔥 ${r.escaped.length} bug${r.escaped.length === 1 ? '' : 's'} reached production`}</div>
        <div className="g-statrow">
          <Stat value={r.spawned} label="hatched" />
          <Stat value={r.caught - r.blocked} label="caught by tests" tone="ok" />
          {r.blocked ? <Stat value={r.blocked} label="blocked by types" tone="ok" /> : null}
          {r.hotfixes ? <Stat value={r.hotfixes} label="hotfixed" tone="gold" /> : null}
          <Stat value={r.escaped.length} label="escaped" tone={clean ? 'ok' : 'bad'} />
          <Stat value={`${report.uptimeAfter}%`} label={`uptime (−${Math.round((report.uptimeBefore - report.uptimeAfter) * 10) / 10})`} tone={report.uptimeAfter >= 75 ? 'ok' : 'bad'} />
        </div>
        {r.escaped.length ? (
          <div className="g-escaped">
            <div className="g-label">What got through, and what would have stopped it</div>
            {r.escaped.slice(0, 6).map((e) => {
              const fn = functionFor(board.data, e.origin, e.kind);
              return (
                <div key={e.bug} className="g-escape">
                  <span className="g-escape__glyph" style={{ background: BUGS[e.kind].color }}>
                    {BUGS[e.kind].glyph}
                  </span>
                  <div className="g-escape__body">
                    <div className="g-escape__head">
                      <b>{BUGS[e.kind].name}</b> from <code>{board.data.files.paths[e.origin]}</code>
                      {fn ? (
                        <>
                          {' '}
                          in <code>{fn.name}()</code>
                        </>
                      ) : null}
                    </div>
                    <div className="g-escape__why">{whyEscaped(board, d, e)}</div>
                    <div className="g-escape__real">
                      Real bug: {BUGS[e.kind].bug.toLowerCase()}, e.g. <code>{BUGS[e.kind].example}</code>
                    </div>
                  </div>
                  <button type="button" className="g-btn g-btn--blue g-btn--sm" onClick={() => void enterBuilding(e.origin, fn ? { line: fn.start } : {})}>
                    🔎 Inspect
                  </button>
                </div>
              );
            })}
            {r.escaped.length > 6 ? <div className="g-muted">…and {r.escaped.length - 6} more</div> : null}
          </div>
        ) : (
          <p className="g-lead">Every bug was stopped before production. Your tests did the work, not your on-call engineers.</p>
        )}
        {top.length ? (
          <div className="g-mvp">
            <div className="g-label">Best defenders</div>
            {top.map((k) => (
              <span key={k.tower} className="g-chip">
                {k.kind === 'unit' ? '🏹' : k.kind === 'integration' ? '💣' : k.kind === 'e2e' ? '🔮' : '🗼'} {fileName(board.data, k.host)} · {k.count} stopped
              </span>
            ))}
          </div>
        ) : null}
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--green g-btn--lg" onClick={continueSeason} data-testid="siege-continue">
            {last ? 'See the season results ▶' : `Plan sprint ${season.sprint + 1} ▶`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ value, label, tone }: { value: number | string; label: string; tone?: 'ok' | 'bad' | 'gold' }) {
  return (
    <div className={`g-stat ${tone ? `g-stat--${tone}` : ''}`}>
      <div className="g-stat__value">{value}</div>
      <div className="g-stat__label">{label}</div>
    </div>
  );
}

function SeasonEnd() {
  const board = useGame((s) => s.board);
  const season = useGame((s) => s.season);
  const veteran = useGame((s) => s.veteran);
  const [copied, setCopied] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const plan = useMemo(() => (season && board ? seasonPlan() : ''), [season, board]);
  if (!board || !season) return null;
  const stars = seasonStars(season);
  const outage = season.uptime <= 0;
  const faced = [...new Set(season.reports.flatMap((r) => Object.entries(r.result.byKind).filter(([, v]) => v.spawned > 0).map(([k]) => k)))] as (keyof typeof BUGS)[];
  return (
    <div className="g-modal-wrap">
      <div className="g-modal g-end" data-testid="siege-end">
        <div className="g-modal__kicker">{board.frontName}</div>
        <div className="g-modal__title">{outage ? '💥 Production went down' : stars.every(Boolean) ? '🏆 Flawless season!' : '🏁 Season complete'}</div>
        <Stars value={stars} size="lg" labels={['Production survived', 'Roadmap shipped', 'Uptime ≥ 75%']} />
        <div className="g-statrow">
          <Stat value={seasonScore(season).toLocaleString()} label="score" tone="gold" />
          <Stat value={`${season.uptime}%`} label="final uptime" tone={season.uptime >= 75 ? 'ok' : 'bad'} />
          <Stat value={season.users.toLocaleString()} label="users won" />
          <Stat value={caughtTotal(season)} label="bugs stopped" tone="ok" />
          <Stat value={`${season.tickets.filter((t) => t.shipped).length}/${season.tickets.length}`} label="tickets shipped" />
        </div>
        {faced.length ? (
          <div className="g-lessons">
            <div className="g-label">What you practised</div>
            {faced.map((k) => (
              <div key={k} className="g-lesson">
                <span>{BUGS[k].glyph}</span>
                <span>{BUGS[k].lesson}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="g-plan">
          <div className="g-plan__head">
            <div className="g-label">Your season as real work</div>
            <button type="button" className="g-btn g-btn--gray g-btn--sm" onClick={() => setShowPlan(!showPlan)} data-testid="siege-show-plan">
              {showPlan ? 'Hide' : 'Show'} the test plan
            </button>
            <button
              type="button"
              className="g-btn g-btn--blue g-btn--sm"
              onClick={() => {
                void navigator.clipboard?.writeText(plan).then(() => setCopied(true));
              }}
              data-testid="siege-copy-plan"
            >
              {copied ? '✓ Copied' : '📋 Copy as Markdown'}
            </button>
          </div>
          {showPlan ? (
            <pre className="g-plan__text" data-testid="siege-plan">
              {plan}
            </pre>
          ) : null}
        </div>
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--gray" onClick={exitGame}>
            Back to the city
          </button>
          <button type="button" className="g-btn g-btn--purple" onClick={() => openRaid({ front: board.front })} data-testid="siege-to-raid">
            🗡️ Raid this city
          </button>
          {!veteran && stars[0] ? (
            <button type="button" className="g-btn g-btn--orange" onClick={() => newSeasonSameCity(true)}>
              💀 Veteran season
            </button>
          ) : null}
          <button type="button" className="g-btn g-btn--green g-btn--lg" onClick={() => newSeasonSameCity()} data-testid="siege-again">
            Play again ▶
          </button>
        </div>
      </div>
    </div>
  );
}
