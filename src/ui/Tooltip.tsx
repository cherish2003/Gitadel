import { useApp, getEngine } from '../app/store';
import { DEBT_TIERS, ROLES, ROLE_LABEL, languageColor } from '../engine/mapping/visual';
import { FLAG_DELETED, FLAG_SYNTHETIC } from '../engine/data/types';
import { fmtNum } from './format';

/** Hover tooltip that follows the cursor over buildings and districts. */
export function Tooltip() {
  const hover = useApp((s) => s.hover);
  const data = useApp((s) => s.data);
  const palette = useApp((s) => s.paletteOpen);
  if (!hover || !data || palette) return null;
  const left = Math.min(hover.x + 16, window.innerWidth - 330);
  const top = hover.y + 18;
  const view = getEngine()?.view;
  if (hover.building >= 0) {
    const b = hover.building;
    const f = data.files;
    if (f.flags[b] & FLAG_SYNTHETIC) {
      return (
        <div className="tooltip" style={{ left, top }}>
          <b>🏛️ Town Hall · {data.repo.name}</b>
          level {data.stats.townHallLevel} · health {data.stats.healthScore}
        </div>
      );
    }
    const lang = data.languages[f.lang[b]];
    const tier = view ? view.tier[b] : f.tier[b];
    const debt = view ? view.debt[b] : f.debt[b];
    const ruined = view ? view.status[b] === 2 : (f.flags[b] & FLAG_DELETED) !== 0;
    return (
      <div className="tooltip" style={{ left, top, ['--tip' as string]: languageColor(lang) }} data-testid="tooltip">
        <b>{f.paths[b]}</b>
        {ruined ? (
          <span>🪦 demolished</span>
        ) : (
          <span>
            {ROLE_LABEL[ROLES[f.role[b]]]} · {fmtNum(view ? view.loc[b] : f.loc[b])} lines · L{view ? view.level[b] : f.level[b]} ·{' '}
            <span style={{ color: DEBT_TIERS[tier].color }}>
              {DEBT_TIERS[tier].name} {Math.round(debt)}
            </span>
          </span>
        )}
      </div>
    );
  }
  if (hover.district >= 0) {
    const d = data.districts[hover.district];
    return (
      <div className="tooltip" style={{ left, top, ['--tip' as string]: d.color }}>
        <b>▦ {d.name}</b>
        {d.fileCount} files · avg debt {Math.round(d.avgDebt)}
      </div>
    );
  }
  return null;
}
