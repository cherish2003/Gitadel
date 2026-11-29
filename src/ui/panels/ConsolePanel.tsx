import { useApp } from '../../app/store';
import { HudMeter, HudWindow } from '../Hud';
import { fmtDate, fmtNum, fmtPct } from '../format';

/** "Mayor console": repository identity, Town Hall level, health meters and CoC-style resources. */
export function ConsolePanel() {
  const data = useApp((s) => s.data);
  const expanded = useApp((s) => s.hud.console);
  const toggle = useApp((s) => s.toggleHud);
  const set = useApp((s) => s.set);
  const time = useApp((s) => s.time);
  const selecting = useApp((s) => s.selection.building >= 0 || s.selection.district >= 0);
  const ingest = useApp((s) => s.ingest);
  if (!data) return null;
  const s = data.stats;
  const healthTone = s.healthScore > 66 ? '#5ee28a' : s.healthScore > 40 ? '#fcd34d' : '#f87171';
  return (
    <HudWindow
      id="hud-console"
      title={`${data.repo.owner} / ${data.repo.name}`}
      expanded={expanded && !selecting}
      onToggle={() => toggle('console')}
      meta={<span className="hud-pill">{time.commit === null ? 'HEAD' : 'replay'}</span>}
      actions={
        <button type="button" className="hud-icon-btn" title="Search files (Ctrl+K)" aria-label="Search files" onClick={() => set({ paletteOpen: true })}>
          ⌘K
        </button>
      }
      footer={
        <>
          <span>Town Hall · L{s.townHallLevel}</span>
          <span>{fmtNum(s.files)} structures · {data.districts.length} districts</span>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 2 }}>
        <div className="title-big" title={data.repo.name}>
          {data.repo.name}
        </div>
        <div className="title-sub">
          {data.repo.owner} · {data.repo.defaultBranch}
          {data.repo.headSha ? ` @ ${data.repo.headSha.slice(0, 7)}` : ''} · {ingest ? (ingest.via === 'server' ? 'analyzed by the server' : 'analyzed in your browser') : data.repo.synthetic ? 'generated demo' : 'mayor console'}
        </div>
      </div>
      <div className="hud-resources">
        <Res icon="🪙" value={fmtNum(s.loc)} label="Gold · lines" color="#f5c542" />
        <Res icon="⚗" value={fmtPct(s.coverage)} label="Elixir · coverage" color="#d16bff" />
        <Res icon="🌑" value={fmtNum(s.debtPoints)} label="Dark elixir · debt" color="#9b7bd1" />
        <Res icon="🔨" value={`${s.activeContributors}/${s.contributors}`} label="Builders · 30d" color="#7fd4ff" />
        <Res icon="🏆" value={String(s.healthScore)} label="Trophies · health" color={healthTone} />
        <Res icon="🏛" value={`L${s.townHallLevel}`} label="Town hall" color="#f2c230" />
      </div>
      <HudMeter label="Village health" readout={`${s.healthScore} / 100`} value={s.healthScore / 100} tone={healthTone} />
      <HudMeter label="Defenses · coverage" readout={fmtPct(s.coverage)} value={Number.isFinite(s.coverage) ? s.coverage : 0} tone="#5bc0ff" />
      <HudMeter label="Avg debt" readout={`${Math.round(s.avgDebt)} / 100`} value={s.avgDebt / 100} tone="#f87171" />
      <div className="hud-label hud-row hud-row--between">
        <span>founded {fmtDate(s.oldest)}</span>
        <span>updated {fmtDate(s.newest)}</span>
      </div>
      {ingest?.warnings.length ? (
        <details data-testid="ingest-warnings">
          <summary className="hud-label" style={{ cursor: 'pointer', color: 'var(--amber)' }}>
            {ingest.warnings.length} analysis notes
          </summary>
          <ul className="err-list" style={{ color: 'var(--amber)' }}>
            {ingest.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {data.warnings.length ? (
        <details>
          <summary className="hud-label" style={{ cursor: 'pointer' }}>
            {data.warnings.length} contract warnings
          </summary>
          <ul className="err-list" style={{ color: 'var(--amber)' }}>
            {data.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </HudWindow>
  );
}

function Res({ icon, value, label, color }: { icon: string; value: string; label: string; color: string }) {
  return (
    <div className="hud-res">
      <span className="hud-res__icon" aria-hidden="true">
        {icon}
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="hud-res__v" style={{ color }}>
          {value}
        </div>
        <div className="hud-res__k">{label}</div>
      </div>
    </div>
  );
}
