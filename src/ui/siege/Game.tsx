import { useEffect, useRef, useState } from 'react';
import { armCard, armTroop, startRelease, togglePause, useGame } from '../../app/siege';
import { getEngine, useApp } from '../../app/store';
import { LIVE_CARDS, PLAN_CARDS } from '../../siege/content';
import { TROOPS } from '../../siege/raid';
import { BannerCard, BuildingCard, FieldGuide, HoverHint, ToastLine } from './parts';
import { RaidHud, RaidTop } from './RaidHud';
import { SiegeHud, SiegeTop } from './SiegeHud';

/** Keys 1–9 pick the card (or troop) in that slot, Space releases or pauses, Esc puts the card down. */
function useHotkeys(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const g = useGame.getState();
      const slot = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
      if (slot >= 0) {
        if (g.mode === 'siege' && g.phase === 'plan' && PLAN_CARDS[slot]) armCard(PLAN_CARDS[slot]);
        else if (g.mode === 'siege' && g.phase === 'release' && LIVE_CARDS[slot]) armCard(LIVE_CARDS[slot]);
        else if (g.mode === 'raid' && (g.phase === 'scout' || g.phase === 'battle') && TROOPS[slot]) armTroop(TROOPS[slot]);
        else return;
        e.preventDefault();
      } else if (e.key === ' ') {
        if (g.mode === 'siege' && g.phase === 'plan') startRelease();
        else if (g.phase === 'release' || g.phase === 'battle') togglePause();
        else return;
        e.preventDefault();
      } else if (e.key === 'Escape' && (g.armed || g.troop)) {
        g.set({ armed: null, troop: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

/** The game screen (Siege or Raid) over the city. Hidden while the player is inside a building. */
export function Game() {
  const mode = useGame((s) => s.mode);
  const hits = useGame((s) => s.hits);
  const inside = useApp((s) => s.interior !== null);
  const [guide, setGuide] = useState(false);
  const wasInside = useRef(false);
  useHotkeys(mode !== null && !inside && !guide);
  // back from reading code: drop the building selection the code view left behind
  useEffect(() => {
    if (wasInside.current && !inside && mode) getEngine()?.select(null);
    wasInside.current = inside;
  }, [inside, mode]);
  if (!mode || inside) return null;
  const help = () => setGuide(true);
  return (
    <div className="game" data-testid="game" data-mode={mode}>
      {hits > 0 ? <div key={hits} className={`g-flash g-flash--${mode}`} /> : null}
      {mode === 'siege' ? <SiegeTop onHelp={help} /> : <RaidTop onHelp={help} />}
      {mode === 'siege' ? <SiegeHud /> : <RaidHud />}
      <BuildingCard />
      <HoverHint />
      <BannerCard />
      <ToastLine />
      {guide ? <FieldGuide onClose={() => setGuide(false)} /> : null}
    </div>
  );
}
