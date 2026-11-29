import { useMemo } from 'react';
import { useApp } from '../../app/store';
import { setLens } from '../../app/actions';
import { LENSES, LENS_IDS, type Ramp } from '../../engine/mapping/lenses';
import { FLAG_DELETED, FLAG_SYNTHETIC } from '../../engine/data/types';
import { languageColor } from '../../engine/mapping/visual';
import { HudWindow } from '../Hud';

const rampCss = (ramp: Ramp) => `linear-gradient(90deg, ${ramp.map(([t, c]) => `${c} ${t * 100}%`).join(', ')})`;

/** Lens switcher: recolours every building by a metric while keeping its shape and condition. */
export function LensPanel() {
  const lens = useApp((s) => s.lens);
  const data = useApp((s) => s.data);
  const expanded = useApp((s) => s.hud.lens);
  const toggle = useApp((s) => s.toggleHud);
  const def = LENSES[lens];

  const dynamicLegend = useMemo(() => {
    if (!data) return [];
    if (lens === 'ownership') {
      const counts = new Map<number, number>();
      for (let i = 0; i < data.files.count; i++) if (data.files.owner[i] >= 0 && !(data.files.flags[i] & (FLAG_DELETED | FLAG_SYNTHETIC))) counts.set(data.files.owner[i], (counts.get(data.files.owner[i]) ?? 0) + 1);
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([c, n]) => ({ color: data.contributors[c].color, label: `${data.contributors[c].login} ${n}` }));
    }
    if (lens === 'language') {
      const counts = new Map<number, number>();
      for (let i = 0; i < data.files.count; i++) counts.set(data.files.lang[i], (counts.get(data.files.lang[i]) ?? 0) + 1);
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 9)
        .map(([l]) => ({ color: languageColor(data.languages[l]), label: data.languages[l] }));
    }
    return def.legend;
  }, [data, lens, def]);

  return (
    <HudWindow id="hud-lens" title="Lenses" hint={def.label} expanded={expanded} onToggle={() => toggle('lens')}>
      <div className="lens-grid" role="radiogroup" aria-label="Lens">
        {LENS_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={lens === id}
            className="lens-btn"
            data-on={lens === id}
            data-testid={`lens-${id}`}
            title={LENSES[id].description}
            onClick={() => setLens(id)}
          >
            <span aria-hidden="true">{LENSES[id].icon}</span>
            {LENSES[id].label}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1.5 }}>{def.description}</div>
      {def.ramp ? <div className="legend-ramp" style={{ background: rampCss(def.ramp) }} /> : null}
      {dynamicLegend.length ? (
        <div className="legend">
          {dynamicLegend.map((l) => (
            <span key={l.label}>
              <i style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      ) : null}
      {lens === 'none' ? <VillageLegend /> : null}
    </HudWindow>
  );
}

function VillageLegend() {
  return (
    <div className="legend" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 10px' }}>
      <span>🏛️ Town Hall = repo</span>
      <span>🧱 walls = district</span>
      <span>🏠 source · 🗼 tests</span>
      <span>🔧 config · 📚 docs</span>
      <span>🔥 fire = critical debt</span>
      <span>🏗️ scaffold = failing</span>
      <span>🌫️ smog = inherited debt</span>
      <span>🏗 crane = high churn</span>
      <span>🚩 banner = owner</span>
      <span>🔺 pennant = bus factor 1</span>
    </div>
  );
}
