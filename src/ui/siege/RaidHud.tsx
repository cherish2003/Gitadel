import { enterBuilding } from '../../app/actions';
import { armTroop, chooseFront, exitGame, openSiege, raidAgain, setSpeed, skipBattle, startRaidScout, useGame } from '../../app/siege';
import { fileName, functionFor } from '../../siege/board';
import { BUGS, CARDS } from '../../siege/content';
import { ARMY_POINTS, RAID_TIME, TROOPS } from '../../siege/raid';
import { Pill, Stars, TopButtons } from './parts';

const THRESHOLDS = [30, 60, 100];

export function RaidTop({ onHelp }: { onHelp: () => void }) {
  const board = useGame((s) => s.board);
  const raid = useGame((s) => s.raid);
  const live = useGame((s) => s.live);
  const phase = useGame((s) => s.phase);
  if (!board || !raid) return null;
  const over = phase === 'raid-over';
  const left = phase === 'battle' ? Math.max(0, Math.ceil(RAID_TIME - (live?.t ?? 0))) : over ? Math.max(0, Math.ceil(RAID_TIME - (raid.result?.duration ?? 0))) : RAID_TIME;
  const army = over ? (raid.result?.budgetLeft ?? 0) : (live?.budget ?? ARMY_POINTS);
  return (
    <div className="g-top" data-testid="game-top">
      <div className="g-top__title">
        <span className="g-mode g-mode--raid">🗡️ Raid</span>
        <span className="g-front">{board.frontName}</span>
      </div>
      <div className="g-top__res">
        <div className="g-damage" data-testid="raid-damage">
          <div className="g-damage__bar">
            <div className="g-damage__fill" style={{ width: `${raid.damage}%` }} />
            {THRESHOLDS.map((t, i) => (
              <span key={t} className={`g-damage__mark ${raid.stars[i] ? 'g-damage__mark--on' : ''}`} style={{ left: `${t}%` }}>
                ★
              </span>
            ))}
          </div>
          <span className="g-damage__label">{raid.damage}% production down</span>
        </div>
        <Pill icon="⏳" value={`${left}s`} label="left" tone={left < 15 ? 'red' : 'blue'} />
        <Pill icon="🪖" value={army} label="army" tone="gold" testId="raid-army" />
      </div>
      <TopButtons onHelp={onHelp} />
    </div>
  );
}

export function RaidHud() {
  const phase = useGame((s) => s.phase);
  return (
    <>
      {phase === 'intro' ? <RaidIntro /> : null}
      {phase === 'scout' || phase === 'battle' ? <TroopBar /> : null}
      {phase === 'raid-over' ? <RaidEnd /> : null}
    </>
  );
}

function RaidIntro() {
  const board = useGame((s) => s.board);
  const fronts = useGame((s) => s.fronts);
  const records = useGame((s) => s.records);
  const raid = useGame((s) => s.raid);
  if (!board || !raid) return null;
  const rec = records[`${board.data.repo.owner}/${board.data.repo.name}`]?.raid;
  return (
    <div className="g-modal-wrap">
      <div className="g-modal g-intro" data-testid="raid-intro">
        <div className="g-modal__kicker">{board.data.repo.owner}/{board.data.repo.name}</div>
        <div className="g-modal__title">🗡️ Raid</div>
        <p className="g-lead">This time you are the bugs. The city is defended by its real test files and a careful team. Find where its tests are thin.</p>
        <ol className="g-steps">
          <li>
            <span>🔭</span> <b>Scout.</b> Towers on the roofs are tests, fences are type walls, tall towers are the repository's own test files. Tap a file to see what defends it.
          </li>
          <li>
            <span>🪖</span> <b>Deploy.</b> Pick a troop, tap a file of the district. Each troop is a kind of bug: send it where nothing counters it.
          </li>
          <li>
            <span>💥</span> <b>Break production.</b> ★ at 30%, ★★ at 60%, ★★★ at a full outage. {ARMY_POINTS} army points, {RAID_TIME} seconds.
          </li>
        </ol>
        <div className="g-intro__row">
          <div className="g-label">Target</div>
          <div className="g-fronts">
            {fronts.map((f) => (
              <button key={f.district} type="button" className={`g-front-btn ${f.district === board.front ? 'g-front-btn--on' : ''}`} onClick={() => chooseFront(f.district)}>
                <span>{f.name}</span>
                <small>
                  risk {Math.round(f.risk * 100)} · {f.files} files
                </small>
              </button>
            ))}
          </div>
        </div>
        <div className="g-intro__row">
          <div className="g-label">Defenses spotted</div>
          <div className="g-chips">
            <span className="g-chip">🏹 {raid.defense.towers.filter((t) => t.kind === 'unit').length} unit towers</span>
            <span className="g-chip">💣 {raid.defense.towers.filter((t) => t.kind === 'integration').length} integration</span>
            <span className="g-chip">🛡️ {raid.defense.walls.length} type walls</span>
            <span className="g-chip">🔮 {raid.defense.towers.some((t) => t.kind === 'e2e') ? 'sentinel at the Town Hall' : 'no sentinel'}</span>
            <span className="g-chip">🗼 {board.suites.length} test files</span>
          </div>
        </div>
        {rec ? (
          <div className="g-record">
            Best here: <Stars value={[rec.stars >= 1, rec.stars >= 2, rec.stars >= 3]} size="sm" /> · {rec.damage}% · {rec.raids} raid{rec.raids === 1 ? '' : 's'}
          </div>
        ) : null}
        {!board.inFront.length ? <p className="g-escape__why">This repository has no source files to raid.</p> : null}
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--gray" onClick={exitGame}>
            Back to the city
          </button>
          <button type="button" className="g-btn g-btn--purple g-btn--lg" onClick={startRaidScout} disabled={!board.inFront.length} data-testid="raid-start">
            Start the raid ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function TroopBar() {
  const troop = useGame((s) => s.troop);
  const live = useGame((s) => s.live);
  const raid = useGame((s) => s.raid);
  const phase = useGame((s) => s.phase);
  const speed = useGame((s) => s.speed);
  if (!raid) return null;
  const budget = live?.budget ?? ARMY_POINTS;
  return (
    <div className="g-bottom g-bottom--live" data-testid="raid-troops">
      <div className="g-live-stats">
        {phase === 'scout' ? <span className="g-muted">Tap a file in the district to send the troop in</span> : null}
        {phase === 'battle' && live ? (
          <>
            <span className="g-bad">💥 {live.escaped} reached production</span>
            <span className="g-ok">🛡 {live.caught} stopped</span>
          </>
        ) : null}
      </div>
      <div className="g-cards">
        {TROOPS.map((k, i) => {
          const b = BUGS[k];
          return (
            <button
              key={k}
              type="button"
              className={`g-cardbtn g-cardbtn--troop ${troop === k ? 'g-cardbtn--armed' : ''} ${budget < b.armyCost ? 'g-cardbtn--poor' : ''}`}
              style={{ ['--card' as string]: b.color }}
              onClick={() => armTroop(k)}
              title={`${b.name}: ${b.bug}. Strong where nobody has: ${b.counter.toLowerCase()}.`}
              data-testid={`troop-${k}`}
            >
              <span className="g-cardbtn__key">{i + 1}</span>
              <span className="g-cardbtn__glyph">{b.glyph}</span>
              <span className="g-cardbtn__name">{b.short}</span>
              <span className="g-cardbtn__cost">🪖{b.armyCost}</span>
              {raid.deployed[k] ? <span className="g-cardbtn__count">×{raid.deployed[k]}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="g-speed">
        {([1, 2, 4] as const).map((s) => (
          <button key={s} type="button" className={`g-speed__btn ${speed === s ? 'g-speed__btn--on' : ''}`} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
        {phase === 'battle' ? (
          <button type="button" className="g-speed__btn" onClick={skipBattle} title="End the raid now" data-testid="raid-skip">
            ⏭
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RaidEnd() {
  const board = useGame((s) => s.board);
  const raid = useGame((s) => s.raid);
  if (!board || !raid || !raid.result) return null;
  const r = raid.result;
  return (
    <div className="g-modal-wrap">
      <div className="g-modal g-end" data-testid="raid-end">
        <div className="g-modal__kicker">{board.frontName}</div>
        <div className="g-modal__title">{raid.stars[2] ? '💥 Production is down!' : raid.stars[0] ? '🗡️ Raid over' : '🛡️ The defenses held'}</div>
        <Stars value={raid.stars} size="lg" labels={['30% down', '60% down', 'Outage']} />
        <div className="g-statrow">
          <div className="g-stat g-stat--bad">
            <div className="g-stat__value">{raid.damage}%</div>
            <div className="g-stat__label">production down</div>
          </div>
          <div className="g-stat">
            <div className="g-stat__value">{r.spawned}</div>
            <div className="g-stat__label">bugs (incl. ripples)</div>
          </div>
          <div className="g-stat g-stat--bad">
            <div className="g-stat__value">{r.escaped.length}</div>
            <div className="g-stat__label">got through</div>
          </div>
          <div className="g-stat g-stat--ok">
            <div className="g-stat__value">{r.caught}</div>
            <div className="g-stat__label">stopped</div>
          </div>
        </div>
        {raid.spots.length ? (
          <div className="g-escaped">
            <div className="g-label">Weak spots you found in this codebase</div>
            {raid.spots.map((s) => {
              const fn = functionFor(board.data, s.building, 'flipper');
              return (
                <div key={s.building} className="g-escape">
                  <span className="g-escape__glyph" style={{ background: '#7f1d1d' }}>
                    🎯
                  </span>
                  <div className="g-escape__body">
                    <div className="g-escape__head">
                      <code>{board.data.files.paths[s.building]}</code>
                    </div>
                    <div className="g-escape__why">{s.reason}</div>
                  </div>
                  <button type="button" className="g-btn g-btn--blue g-btn--sm" onClick={() => void enterBuilding(s.building, fn ? { line: fn.start } : {})}>
                    🔎 Inspect
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
        <p className="g-muted">
          A real team would add tests where your troops walked out. {CARDS.integration.glyph} Integration tests stop Golems, {CARDS.types.glyph} types stop Wraiths, and edge-case tests stop
          Imps. Switch sides and defend {fileName(board.data, board.candidates[0] ?? board.townHall)} in a Siege.
        </p>
        <div className="g-modal__actions">
          <button type="button" className="g-btn g-btn--gray" onClick={exitGame}>
            Back to the city
          </button>
          <button type="button" className="g-btn g-btn--blue" onClick={() => openSiege({ front: board.front })} data-testid="raid-to-siege">
            ⚔ Defend it (Siege)
          </button>
          <button type="button" className="g-btn g-btn--purple g-btn--lg" onClick={raidAgain} data-testid="raid-again">
            Raid again ▶
          </button>
        </div>
      </div>
    </div>
  );
}
