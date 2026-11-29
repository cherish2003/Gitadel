import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getEngine, useApp } from '../../app/store';
import { HudWindow } from '../Hud';
import { fmtDate } from '../format';

const SPEEDS = [5, 25, 100, 400];
const BUCKETS = 120;

/** "Chronicle": replay the commit history and watch the village get built, decay and get repaired. */
export function TimelinePanel() {
  const data = useApp((s) => s.data);
  const time = useApp((s) => s.time);
  const speed = useApp((s) => s.speed);
  const set = useApp((s) => s.set);
  const expanded = useApp((s) => s.hud.timeline);
  const toggle = useApp((s) => s.toggleHud);
  const [scrub, setScrub] = useState<number | null>(null);
  const tl = data?.timeline ?? null;

  const hist = useMemo(() => {
    if (!tl) return [];
    const b = new Array(BUCKETS).fill(0);
    const t0 = tl.commitTime[0];
    const t1 = tl.commitTime[tl.commitCount - 1];
    for (let i = 0; i < tl.commitCount; i++) b[Math.min(BUCKETS - 1, Math.floor(((tl.commitTime[i] - t0) / Math.max(1, t1 - t0)) * BUCKETS))]++;
    const max = Math.max(1, ...b);
    return b.map((v) => v / max);
  }, [tl]);

  if (!data) return null;
  if (!tl) {
    return (
      <HudWindow id="hud-timeline" title="Chronicle" hint="no history" expanded={expanded} onToggle={() => toggle('timeline')}>
        <div style={{ fontSize: 9, color: 'var(--muted)' }}>This city model has no commit history, so it can only be shown at HEAD.</div>
      </HudWindow>
    );
  }
  const last = tl.commitCount - 1;
  const commit = scrub ?? time.commit ?? last;
  const pct = (commit / last) * 100;
  const t0 = tl.commitTime[0];
  const t1 = tl.commitTime[last];
  const cur = tl.commitTime[commit];
  const author = tl.commitAuthor[commit] >= 0 ? data.contributors[tl.commitAuthor[commit]] : null;
  const engine = getEngine();

  const togglePlay = () => {
    if (!engine) return;
    if (time.playing) engine.pause();
    else {
      if (time.commit === null) engine.setTime(0);
      engine.play(speed);
    }
  };

  return (
    <HudWindow
      id="hud-timeline"
      title="Chronicle"
      hint={time.commit === null ? 'head' : time.playing ? 'replaying' : 'paused'}
      expanded={expanded}
      onToggle={() => toggle('timeline')}
      meta={<span className="hud-pill">{tl.commitCount.toLocaleString()} commits</span>}
    >
      <div className="tl-row">
        <button type="button" className="hud-btn hud-btn--primary" onClick={togglePlay} data-testid="timeline-play" aria-label={time.playing ? 'Pause' : 'Play history'}>
          {time.playing ? '❚❚ pause' : '▶ replay'}
        </button>
        <div style={{ display: 'grid', flex: 1, minWidth: 0, gap: 2 }}>
          <div className="tl-hist" aria-hidden="true">
            {hist.map((h, i) => (
              <span key={i} style={{ height: `${Math.max(4, h * 100)}%` }} data-past={(i / BUCKETS) * (t1 - t0) + t0 <= cur} />
            ))}
          </div>
          <input
            className="tl-range"
            type="range"
            min={0}
            max={last}
            value={commit}
            aria-label="Commit"
            data-testid="timeline-range"
            style={{ '--pct': `${pct}%` } as CSSProperties}
            onChange={(e) => {
              const v = Number(e.target.value);
              setScrub(v);
              engine?.pause();
              engine?.setTime(v >= last ? null : v);
            }}
            onPointerUp={() => setScrub(null)}
            onKeyUp={() => setScrub(null)}
          />
        </div>
        <div style={{ display: 'grid', gap: 2, justifyItems: 'end' }}>
          <span className="tl-date">{fmtDate(cur)}</span>
          <span className="hud-label">
            {commit + 1} / {tl.commitCount}
          </span>
        </div>
      </div>
      <div className="tl-row">
        <span className="tl-commit" style={{ flex: 1 }}>
          <span style={{ color: 'var(--amber)' }}>{tl.commitSha[commit]?.slice(0, 7)}</span> {author ? <b style={{ color: author.color }}>{author.login}</b> : null}{' '}
          {tl.commitMessage[commit]}
        </span>
        <span className="hud-label">speed</span>
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className="hud-chip"
            data-on={speed === s}
            onClick={() => {
              set({ speed: s });
              engine?.setSpeed(s);
            }}
          >
            {s}/s
          </button>
        ))}
        <button
          type="button"
          className="hud-chip"
          data-on={time.commit === null}
          onClick={() => {
            engine?.pause();
            engine?.setTime(null);
          }}
        >
          HEAD
        </button>
      </div>
    </HudWindow>
  );
}

/** Minimap with viewport polygon; click or drag to move the camera. */
export function MinimapPanel() {
  const data = useApp((s) => s.data);
  const lens = useApp((s) => s.lens);
  const time = useApp((s) => s.time.commit);
  const filter = useApp((s) => s.filter);
  const highlight = useApp((s) => s.highlight);
  const camera = useApp((s) => s.camera);
  const expanded = useApp((s) => s.hud.minimap);
  const toggle = useApp((s) => s.toggleHud);
  const canvas = useRef<HTMLCanvasElement>(null);
  const meta = useRef({ scale: 1, w: 1, h: 1 });
  const dragging = useRef(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const engine = getEngine();
      const img = engine?.minimap(240);
      const c = canvas.current;
      if (!img || !c) return;
      c.width = img.width;
      c.height = img.height;
      meta.current = { scale: img.scale, w: img.width, h: img.height };
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.pixels), img.width, img.height), 0, 0);
    }, 120);
    return () => window.clearTimeout(id);
  }, [data, lens, time, filter, highlight]);

  if (!data) return null;
  const { scale, w, h } = meta.current;
  const poly = (camera?.polygon ?? getEngine()?.cameraPolygon() ?? []).map(([x, z]) => `${(x / scale / w) * 100},${(z / scale / h) * 100}`).join(' ');

  const move = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * w * scale;
    const z = ((e.clientY - r.top) / r.height) * h * scale;
    getEngine()?.jumpTo(x, z);
  };

  return (
    <HudWindow id="hud-minimap" title="Map" hint={`${data.layout.width}×${data.layout.height}`} expanded={expanded} onToggle={() => toggle('minimap')}>
      <div className="minimap-wrap">
        <canvas
          ref={canvas}
          className="minimap"
          data-testid="minimap"
          onPointerDown={(e) => {
            dragging.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            move(e);
          }}
          onPointerMove={(e) => dragging.current && move(e)}
          onPointerUp={() => (dragging.current = false)}
        />
        <svg className="minimap-view" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={poly} fill="rgba(255,200,80,0.12)" stroke="#fcd34d" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </HudWindow>
  );
}
