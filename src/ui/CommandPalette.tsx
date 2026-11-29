import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/store';
import { applyFilter, selectBuilding, selectDistrict } from '../app/actions';
import { FLAG_SYNTHETIC } from '../engine/data/types';
import { DEBT_TIERS, languageColor } from '../engine/mapping/visual';
import { HudWindow } from './Hud';
import { langMark } from './format';
import { fuzzyScore } from './fuzzy';

interface Result {
  kind: 'file' | 'district';
  index: number;
  label: string;
  score: number;
}

/** Ctrl+K command palette: fuzzy-search files and districts, fly the camera to the pick. */
export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const data = useApp((s) => s.data);
  const set = useApp((s) => s.set);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const deferred = useDeferredValue(query);
  const input = useRef<HTMLInputElement>(null);

  const lower = useMemo(() => (data ? data.files.paths.map((p) => p.toLowerCase()) : []), [data]);

  const results = useMemo<Result[]>(() => {
    if (!data) return [];
    const q = deferred.trim().toLowerCase();
    if (!q) return [];
    const out: Result[] = [];
    data.districts.forEach((d, i) => {
      const s = fuzzyScore(q, d.name.toLowerCase());
      if (s >= 0) out.push({ kind: 'district', index: i, label: d.name, score: s + 5 });
    });
    for (let i = 0; i < lower.length; i++) {
      if (data.files.flags[i] & FLAG_SYNTHETIC) continue;
      const s = fuzzyScore(q, lower[i]);
      if (s >= 0) out.push({ kind: 'file', index: i, label: data.files.paths[i], score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return out;
  }, [data, deferred, lower]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        set({ paletteOpen: !useApp.getState().paletteOpen });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [set]);

  useEffect(() => {
    if (open) {
      setActive(0);
      requestAnimationFrame(() => input.current?.select());
    }
  }, [open]);

  if (!open || !data) return null;
  const close = () => set({ paletteOpen: false });
  const choose = (r: Result | undefined) => {
    if (!r) return;
    if (r.kind === 'file') selectBuilding(r.index);
    else selectDistrict(r.index);
    close();
  };
  const highlightAll = () => {
    set({ highlight: results.filter((r) => r.kind === 'file').map((r) => r.index), paletteOpen: false });
    applyFilter();
  };
  const shown = results.slice(0, 60);

  return (
    <div className="palette-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()} data-testid="palette">
      <HudWindow
        id="hud-palette"
        title="Find a structure"
        hint={query ? `${results.length.toLocaleString()} matches` : 'files & districts'}
        className="palette"
        actions={
          <button type="button" className="hud-icon-btn" onClick={close} aria-label="Close search">
            ✕
          </button>
        }
        footer={
          <>
            <span>
              <span className="kbd">↑↓</span> move · <span className="kbd">enter</span> fly · <span className="kbd">esc</span> close
            </span>
            <button type="button" className="hud-chip" disabled={!results.length} onClick={highlightAll}>
              highlight all matches
            </button>
          </>
        }
      >
        <input
          ref={input}
          className="hud-input"
          placeholder="› type a path, e.g. billing/invoice"
          value={query}
          aria-label="Search files"
          data-testid="palette-input"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(shown.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') choose(shown[active]);
          }}
        />
        <div className="palette-list" role="listbox">
          {shown.map((r, i) => {
            if (r.kind === 'district') {
              const d = data.districts[r.index];
              return (
                <button key={`d${r.index}`} type="button" role="option" aria-selected={i === active} className="palette-item" data-active={i === active} onClick={() => choose(r)} onMouseEnter={() => setActive(i)}>
                  <span className="insp-mark" style={{ borderColor: d.color, color: d.color }}>
                    ▦
                  </span>
                  <span className="palette-path">{d.name}</span>
                  <small>district · {d.fileCount} files</small>
                </button>
              );
            }
            const lang = data.languages[data.files.lang[r.index]];
            const c = languageColor(lang);
            const tier = data.files.tier[r.index];
            return (
              <button key={r.index} type="button" role="option" aria-selected={i === active} className="palette-item" data-active={i === active} onClick={() => choose(r)} onMouseEnter={() => setActive(i)}>
                <span className="insp-mark" style={{ background: c, borderColor: c, color: '#0b1020' }}>
                  {langMark(lang)}
                </span>
                <span className="palette-path">{r.label}</span>
                <small style={{ color: DEBT_TIERS[tier].color }}>{DEBT_TIERS[tier].name}</small>
              </button>
            );
          })}
          {query && !results.length ? <div className="hud-label" style={{ padding: 8 }}>No structure matches.</div> : null}
        </div>
      </HudWindow>
    </div>
  );
}
