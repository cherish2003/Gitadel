import { useEffect, useRef } from 'react';
import { CityEngine } from '../engine/CityEngine';
import { setEngine, useApp } from '../app/store';
import { enterBuilding } from '../app/actions';

/** Hosts the WebGL engine and forwards its events into the app store (throttled where it matters). */
export function CityView() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current!;
    const st = useApp.getState();
    const engine = new CityEngine(el, { quality: st.quality });
    engine.setPixelArt(st.pixelArt);
    engine.setOverlays(st.overlays);
    setEngine(engine);
    (window as unknown as { __gitadel?: CityEngine }).__gitadel = engine;
    const set = useApp.getState().set;
    let hoverRaf = 0;
    let pendingHover: Parameters<Parameters<typeof engine.on<'hover'>>[1]>[0] | null = null;
    const offs = [
      engine.on('select', (e) => set({ selection: e })),
      engine.on('hover', (e) => {
        pendingHover = e;
        if (!hoverRaf)
          hoverRaf = requestAnimationFrame(() => {
            hoverRaf = 0;
            const cur = useApp.getState().hover;
            const next = pendingHover!;
            if (!cur || cur.building !== next.building || cur.district !== next.district || Math.abs(cur.x - next.x) > 2 || Math.abs(cur.y - next.y) > 2)
              set({ hover: next.building < 0 && next.district < 0 ? null : next });
          });
      }),
      engine.on('time', (e) => set({ time: e })),
      engine.on('camera', (e) => set({ camera: e })),
      engine.on('stats', (e) => set({ stats: e })),
      engine.on('enter', (e) => void enterBuilding(e.building)),
    ];
    return () => {
      offs.forEach((off) => off());
      cancelAnimationFrame(hoverRaf);
      setEngine(null);
      engine.dispose();
    };
  }, []);

  return (
    <div className="city-view" ref={ref} data-testid="city-view">
      <div className="vignette" />
    </div>
  );
}
