import { useRef, useState } from 'react';
import { getEngine, useApp } from '../../app/store';
import { loadCity } from '../../app/actions';
import type { MockPreset } from '../../mock/generator';
import type { Quality } from '../../engine/CityEngine';
import { HudWindow } from '../Hud';

/** Data source, quality and overlay toggles. */
export function SettingsPanel() {
  const st = useApp();
  const expanded = st.hud.settings;
  const [seed, setSeed] = useState(st.source.kind === 'mock' ? st.source.seed : 7);
  const [preset, setPreset] = useState<MockPreset>(st.source.kind === 'mock' ? st.source.preset : 'medium');
  const [url, setUrl] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const engine = getEngine();

  const setQuality = (q: Quality) => {
    st.set({ quality: q });
    engine?.setQuality(q);
  };
  const toggleOverlay = (k: keyof typeof st.overlays) => {
    const overlays = { ...st.overlays, [k]: !st.overlays[k] };
    st.set({ overlays });
    engine?.setOverlays(overlays);
  };

  return (
    <HudWindow id="hud-settings" title="Settings" hint={st.quality} expanded={expanded} onToggle={() => st.toggleHud('settings')}>
      <div style={{ display: 'grid', gap: 5 }}>
        <span className="hud-label">mock repository</span>
        <div className="hud-row" style={{ alignItems: 'center' }}>
          <select className="hud-select" value={preset} onChange={(e) => setPreset(e.target.value as MockPreset)} aria-label="Preset" data-testid="preset-select">
            <option value="small">small · ~500 files</option>
            <option value="medium">medium · ~10k files</option>
            <option value="large">large · ~60k files</option>
          </select>
          <input className="hud-input" style={{ width: 70 }} type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} aria-label="Seed" />
          <button type="button" className="hud-btn hud-btn--primary" data-testid="generate" onClick={() => loadCity({ kind: 'mock', preset, seed })}>
            build
          </button>
        </div>
        <span className="hud-label">city model json</span>
        <div className="hud-row" style={{ alignItems: 'center' }}>
          <input className="hud-input" placeholder="https://…/city.json" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Model URL" />
          <button type="button" className="hud-btn" disabled={!url} onClick={() => loadCity({ kind: 'url', url })}>
            load
          </button>
        </div>
        <button type="button" className="hud-btn" onClick={() => fileRef.current?.click()}>
          open local file… (or drop it on the map)
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) loadCity({ kind: 'file', name: f.name, text: await f.text() });
            e.target.value = '';
          }}
        />
      </div>
      <div className="hud-sep" />
      <div style={{ display: 'grid', gap: 5 }}>
        <span className="hud-label">quality</span>
        <div className="hud-wrap">
          {(['low', 'medium', 'high'] as Quality[]).map((q) => (
            <button key={q} type="button" className="hud-chip" data-on={st.quality === q} onClick={() => setQuality(q)}>
              {q}
            </button>
          ))}
          <button
            type="button"
            className="hud-chip"
            data-on={st.pixelArt}
            onClick={() => {
              st.set({ pixelArt: !st.pixelArt });
              engine?.setPixelArt(!st.pixelArt);
            }}
          >
            pixel art
          </button>
          <button type="button" className="hud-chip" data-on={st.showPerf} onClick={() => st.set({ showPerf: !st.showPerf })}>
            perf hud
          </button>
        </div>
        <span className="hud-label">overlays</span>
        <div className="hud-wrap">
          {(Object.keys(st.overlays) as (keyof typeof st.overlays)[]).map((k) => (
            <button key={k} type="button" className="hud-chip" data-on={st.overlays[k]} onClick={() => toggleOverlay(k)}>
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="hud-sep" />
      <div className="hud-label" style={{ lineHeight: 1.8 }}>
        <span className="kbd">drag</span> pan · <span className="kbd">wheel</span> zoom · <span className="kbd">Q</span>/<span className="kbd">E</span> rotate ·{' '}
        <span className="kbd">WASD</span> move · <span className="kbd">F</span> focus · <span className="kbd">H</span> home · <span className="kbd">Ctrl K</span> search ·{' '}
        <span className="kbd">Esc</span> deselect
      </div>
    </HudWindow>
  );
}
