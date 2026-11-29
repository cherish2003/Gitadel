import { useMemo } from 'react';
import { useApp } from '../../app/store';
import { selectBuilding, updateFilter } from '../../app/actions';
import { DEBT_TIERS, ROLES, ROLE_LABEL, languageColor } from '../../engine/mapping/visual';
import { FLAG_DELETED, FLAG_SYNTHETIC } from '../../engine/data/types';
import { HudWindow } from '../Hud';
import { alpha, fmtNum, fmtPct, langMark } from '../format';

/** "City scan": structure count, language chips (click to filter), condition breakdown. */
export function ScanPanel() {
  const data = useApp((s) => s.data);
  const expanded = useApp((s) => s.hud.scan);
  const toggle = useApp((s) => s.toggleHud);
  const filter = useApp((s) => s.filter);
  const status = useApp((s) => s.status);

  const langs = useMemo(() => {
    if (!data) return [];
    const counts = new Map<number, number>();
    for (let i = 0; i < data.files.count; i++) {
      if (data.files.flags[i] & (FLAG_DELETED | FLAG_SYNTHETIC)) continue;
      counts.set(data.files.lang[i], (counts.get(data.files.lang[i]) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([lang, count]) => ({ lang, name: data.languages[lang], count }));
  }, [data]);

  const tiers = data?.stats.tierCounts ?? [0, 0, 0, 0, 0];
  const tierTotal = tiers.reduce((a, b) => a + b, 0) || 1;

  return (
    <HudWindow
      id="hud-scan"
      title="City scan"
      hint={status === 'ready' ? 'live' : status}
      expanded={expanded}
      onToggle={() => toggle('scan')}
      meta={
        <span className="hud-pill">
          <span className={`hud-dot ${status === 'ready' ? 'hud-dot--live' : ''}`} />
          {status === 'ready' ? 'synced' : 'linking'}
        </span>
      }
    >
      <div className="hud-row">
        <span className="hud-figure" data-testid="structure-count">
          {data ? fmtNum(data.stats.files) : '—'}
        </span>
        <span className="hud-label" style={{ flex: 1 }}>
          structures mapped
        </span>
        <span className="hud-label">{langs.length} types</span>
      </div>
      <div className="hud-wrap">
        {langs.slice(0, 14).map(({ lang, name, count }) => {
          const c = languageColor(name);
          const on = filter.languages.includes(lang);
          return (
            <button
              key={lang}
              type="button"
              className="hud-chip"
              data-on={on}
              title={`${count} ${name} files — click to filter`}
              style={on ? undefined : { borderColor: alpha(c, 0.6), background: alpha(c, 0.14), color: c }}
              onClick={() => updateFilter({ languages: on ? filter.languages.filter((l) => l !== lang) : [...filter.languages, lang] })}
            >
              <span>{langMark(name)}</span>
              <span style={{ color: 'var(--fg)', opacity: 0.75 }}>{fmtNum(count)}</span>
            </button>
          );
        })}
      </div>
      <div style={{ display: 'grid', gap: 4 }}>
        <div className="hud-label hud-row hud-row--between">
          <span>condition</span>
          <span>{fmtPct((tiers[3] + tiers[4]) / tierTotal)} failing</span>
        </div>
        <div className="hud-stack" title={DEBT_TIERS.map((t, i) => `${t.name}: ${tiers[i]}`).join('\n')}>
          {DEBT_TIERS.map((t, i) => (
            <span key={t.name} style={{ width: `${(tiers[i] / tierTotal) * 100}%`, background: t.color }} />
          ))}
        </div>
        <div className="hud-wrap">
          {DEBT_TIERS.map((t, i) => {
            const on = filter.minTier === i && i > 0;
            return (
              <button
                key={t.name}
                type="button"
                className="hud-chip"
                data-on={on}
                title={i === 0 ? 'Show every building' : `Show only ${t.name.toLowerCase()} or worse`}
                onClick={() => updateFilter({ minTier: on || i === 0 ? 0 : i })}
              >
                <i style={{ width: 6, height: 6, background: t.color, display: 'inline-block' }} />
                {t.name} <span style={{ opacity: 0.6 }}>{tiers[i]}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div style={{ display: 'grid', gap: 4 }}>
        <span className="hud-label">building types</span>
        <div className="hud-wrap">
          {ROLES.map((r, i) => {
            const on = filter.roles.includes(i);
            return (
              <button
                key={r}
                type="button"
                className="hud-chip"
                data-on={on}
                onClick={() => updateFilter({ roles: on ? filter.roles.filter((x) => x !== i) : [...filter.roles, i] })}
              >
                {ROLE_LABEL[r]}
              </button>
            );
          })}
        </div>
      </div>
      {data && data.stats.tierCounts[4] > 0 ? <WorstBuildings /> : null}
    </HudWindow>
  );
}

function WorstBuildings() {
  const data = useApp((s) => s.data)!;
  const worst = useMemo(() => {
    const idx: number[] = [];
    for (let i = 0; i < data.files.count; i++) if (data.files.tier[i] >= 4 && !(data.files.flags[i] & FLAG_DELETED)) idx.push(i);
    return idx.sort((a, b) => data.files.debt[b] * Math.log1p(data.files.loc[b]) - data.files.debt[a] * Math.log1p(data.files.loc[a])).slice(0, 5);
  }, [data]);
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span className="hud-label">on fire</span>
      <div className="insp-list">
        {worst.map((b) => (
          <button key={b} type="button" className="insp-link" onClick={() => selectBuilding(b)} title={data.files.paths[b]}>
            <i style={{ background: '#b71c1c' }} />
            <span>{data.files.paths[b]}</span>
            <em>{Math.round(data.files.debt[b])}</em>
          </button>
        ))}
      </div>
    </div>
  );
}
