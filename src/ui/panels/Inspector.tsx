import { useEffect, useMemo } from 'react';
import { useApp } from '../../app/store';
import { clearSelection, enterBuilding, selectBuilding, selectDistrict } from '../../app/actions';
import { isEpicenter, knownReach, probe, probesLeft, toggleMark } from '../../app/training';
import { DEBT_KINDS } from '../../contract';
import { DEBT_KIND_COUNT, FLAG_DELETED, FLAG_SYNTHETIC, FLAG_VENDORED, FLAG_GENERATED, SYM_LEAF, SYM_UNUSED, type CityData } from '../../engine/data/types';
import { coverageColor } from '../../interior/palette';
import { DEBT_RAMP, sampleRamp } from '../../engine/mapping/lenses';
import {
  ARCHETYPES,
  ARCHETYPE_LABEL,
  DEBT_KIND_LABEL,
  DEBT_TIERS,
  LEVEL_BANDS,
  ROLES,
  ROLE_LABEL,
  SYMPTOMS,
  SYMPTOM_GUARDED,
  bandFor,
  languageColor,
} from '../../engine/mapping/visual';
import { getEngine } from '../../app/store';
import { HudWindow } from '../Hud';
import { basename, dirname, fmtAgo, fmtDate, fmtNum, fmtPct, langMark, rgbCss } from '../format';
import { ChangeImpactPanel } from './ChangeImpact';

const debtColor = (d: number) => rgbCss(sampleRamp(DEBT_RAMP, d / 100));

/** Inspector for the selected building or district. */
export function Inspector() {
  const sel = useApp((s) => s.selection);
  const data = useApp((s) => s.data);
  const expanded = useApp((s) => s.hud.inspector);
  if (!data) return null;
  if (sel.building >= 0) return <BuildingInspector data={data} b={sel.building} expanded={expanded} />;
  if (sel.district >= 0) return <DistrictInspector data={data} d={sel.district} expanded={expanded} />;
  return null;
}

function BuildingInspector({ data, b, expanded }: { data: CityData; b: number; expanded: boolean }) {
  const toggle = useApp((s) => s.toggleHud);
  const time = useApp((s) => s.time);
  const session = useApp((s) => s.session);
  const fog = session?.puzzle.kind === 'blast-radius' && session.status === 'playing';
  const f = data.files;
  const engine = getEngine();
  const view = engine?.view;
  const synthetic = (f.flags[b] & FLAG_SYNTHETIC) !== 0;
  const lang = data.languages[f.lang[b]];
  const color = languageColor(lang);
  const role = ROLES[f.role[b]];
  const debt = view ? view.debt[b] : f.debt[b];
  const tier = view ? view.tier[b] : f.tier[b];
  const level = view ? view.level[b] : f.level[b];
  const floors = view ? view.floors[b] : f.floors[b];
  const exposure = view ? view.exposure[b] : f.exposure[b];
  const symptoms = view ? view.symptoms[b] : f.symptoms[b];
  const loc = view ? view.loc[b] : f.loc[b];
  const coverage = view ? view.coverage[b] : f.coverage[b];
  const excluded = (f.flags[b] & (FLAG_VENDORED | FLAG_GENERATED)) !== 0;

  const rel = useMemo(() => {
    const e = data.edges;
    const deps: { b: number; w: number; kind: number }[] = [];
    const users: { b: number; w: number; kind: number }[] = [];
    for (let k = e.outOffset[b]; k < e.outOffset[b + 1]; k++) {
      const ei = e.outEdges[k];
      deps.push({ b: e.to[ei], w: e.weight[ei], kind: e.kind[ei] });
    }
    for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) {
      const ei = e.inEdges[k];
      users.push({ b: e.from[ei], w: e.weight[ei], kind: e.kind[ei] });
    }
    deps.sort((x, y) => f.debt[y.b] * y.w - f.debt[x.b] * x.w);
    users.sort((x, y) => y.w - x.w);
    return { deps, users, tests: users.filter((u) => u.kind === 1) };
  }, [data, b, f]);

  const authors = useMemo(() => {
    const out: { c: number; share: number }[] = [];
    for (let k = f.authorOffset[b]; k < f.authorOffset[b + 1]; k++) out.push({ c: f.authorIdx[k], share: f.authorShare[k] });
    return out;
  }, [f, b]);

  const history = useMemo(() => {
    const tl = data.timeline;
    if (!tl) return null;
    const lo = tl.evOffset[b];
    const hi = tl.evOffset[b + 1];
    if (hi - lo < 2) return null;
    const pts: { t: number; debt: number; loc: number }[] = [];
    for (let k = lo; k < hi; k++) if (tl.evOp[k] !== 2) pts.push({ t: tl.commitTime[tl.evCommit[k]], debt: tl.evDebt[k], loc: tl.evLoc[k] });
    return pts;
  }, [data, b]);

  const prs = data.pullRequests.filter((p) => p.files.includes(b));
  const archetype = ARCHETYPES[f.archetype[b]];
  const url = data.repo.url && !synthetic ? `${data.repo.url}/blob/${data.repo.defaultBranch}/${f.paths[b]}` : null;
  const now = time.time || Date.parse(data.repo.generatedAt);

  if (synthetic) {
    return (
      <HudWindow id="hud-inspector" title="Town Hall" hint={`L${data.stats.townHallLevel}`} expanded={expanded} onToggle={() => toggle('inspector')} actions={<CloseBtn />}>
        <div className="insp-path">{data.repo.owner}/{data.repo.name}</div>
        <div className="hud-wrap">
          <Chip k="files" v={fmtNum(data.stats.files)} />
          <Chip k="lines" v={fmtNum(data.stats.loc)} />
          <Chip k="health" v={`${data.stats.healthScore}`} />
          <Chip k="districts" v={`${data.districts.length}`} />
        </div>
        <div style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1.5 }}>
          The Town Hall stands for the repository itself. Its level grows with the project's age, size and overall health.
        </div>
      </HudWindow>
    );
  }

  return (
    <HudWindow
      id="hud-inspector"
      title={basename(f.paths[b])}
      hint={lang}
      accent={color}
      expanded={expanded}
      onToggle={() => toggle('inspector')}
      icon={
        <span className="insp-mark" style={{ background: color, borderColor: color, color: '#0b1020' }}>
          {langMark(lang)}
        </span>
      }
      actions={
        <>
          <button type="button" className="hud-icon-btn" title="Fly to building (F)" aria-label="Fly to building" onClick={() => engine?.focus(b)}>
            ◎
          </button>
          <CloseBtn />
        </>
      }
      footer={
        <>
          <span>{ARCHETYPE_LABEL[archetype]}</span>
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--amber)' }}>
              open on github ↗
            </a>
          ) : (
            <span />
          )}
        </>
      }
    >
      <div className="insp-path" title={f.paths[b]}>
        {dirname(f.paths[b])}
      </div>
      <div className="hud-wrap">
        <Chip k="lines" v={fmtNum(loc)} />
        <Chip k="type" v={ROLE_LABEL[role]} />
        <Chip k="level" v={`${level} · ${LEVEL_BANDS[bandFor(level)].name}`} />
        <Chip k="floors" v={`${floors}`} />
        <Chip k="complexity" v={fmtNum(f.complexity[b])} />
        <Chip k="commits" v={fmtNum(f.commits[b])} />
        <Chip k="coverage" v={fmtPct(coverage)} />
        <Chip k="churn 90d" v={fmtNum(f.churn90[b])} />
        <Chip k="created" v={fmtDate(f.createdAt[b])} />
        <Chip k="changed" v={fmtAgo(f.modifiedAt[b], now)} />
        {f.flags[b] & FLAG_DELETED ? <Chip k="status" v="demolished" /> : null}
        {f.prCount[b] ? <Chip k="open PRs" v={`${f.prCount[b]}`} /> : null}
      </div>
      {fog ? <BlastTools data={data} b={b} deps={rel.deps} /> : null}
      {!(f.flags[b] & FLAG_DELETED) && !fog ? (
        <button type="button" className="hud-btn hud-btn--primary insp-enter" onClick={() => enterBuilding(b)} data-testid="enter-building" title="Go inside: one floor per function, its control flow drawn as tracks beside the code">
          ⌂ enter building <span className="kbd">Enter</span>
        </button>
      ) : null}
      {!session && time.commit === null && !(f.flags[b] & FLAG_DELETED) ? <ChangeImpactPanel key={b} data={data} building={b} /> : null}
      <Floors data={data} b={b} />

      {excluded ? (
        <div style={{ fontSize: 9, color: 'var(--muted)' }}>Vendored / generated code is fenced off: it is excluded from debt visuals.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="hud-label hud-row hud-row--between">
              <span>
                technical debt · <b style={{ color: DEBT_TIERS[tier].color }}>{DEBT_TIERS[tier].name}</b>
              </span>
              <span>{Math.round(debt)} / 100</span>
            </div>
            <div className="hud-bar" style={{ height: 8 }}>
              <span style={{ width: `${debt}%`, background: debtColor(debt) }} />
            </div>
            <div className="hud-bars">
              {DEBT_KINDS.map((k, j) => {
                const v = f.breakdown[b * DEBT_KIND_COUNT + j];
                return (
                  <Bar key={k} label={DEBT_KIND_LABEL[k]} value={v} />
                );
              })}
            </div>
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="hud-label hud-row hud-row--between">
              <span>inherited debt (exposure)</span>
              <span>{Math.round(exposure)}</span>
            </div>
            <div className="hud-bar">
              <span style={{ width: `${Math.min(100, exposure)}%`, background: '#7e57c2' }} />
            </div>
          </div>
          <Symptoms bits={symptoms} />
        </>
      )}

      {history ? <Sparkline points={history} /> : null}

      {authors.length ? (
        <div style={{ display: 'grid', gap: 3 }}>
          <span className="hud-label">owners · bus factor {f.busFactor[b]}</span>
          <div className="hud-wrap">
            {authors.slice(0, 5).map((a) => (
              <span key={a.c} className="hud-chip" style={{ borderColor: data.contributors[a.c].color }}>
                <i style={{ width: 6, height: 6, background: data.contributors[a.c].color, display: 'inline-block' }} />
                {data.contributors[a.c].login} <span style={{ opacity: 0.6 }}>{fmtPct(a.share)}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {fog ? null : (
        <>
          <LinkList title={`depends on · ${rel.deps.length}`} items={rel.deps.filter((d) => d.kind !== 1)} data={data} />
          <LinkList title={`used by · ${rel.users.length - rel.tests.length}`} items={rel.users.filter((d) => d.kind !== 1)} data={data} />
          {rel.tests.length ? <LinkList title={`defended by · ${rel.tests.length} tests`} items={rel.tests} data={data} /> : null}
        </>
      )}
      {prs.length ? (
        <div style={{ display: 'grid', gap: 3 }}>
          <span className="hud-label">upgrades in progress</span>
          {prs.slice(0, 4).map((p) => (
            <div key={p.number} style={{ fontSize: 9 }}>
              <span style={{ color: p.state === 'draft' ? 'var(--muted)' : 'var(--good)' }}>#{p.number}</span> {p.title}
            </div>
          ))}
        </div>
      ) : null}
    </HudWindow>
  );
}

function DistrictInspector({ data, d, expanded }: { data: CityData; d: number; expanded: boolean }) {
  const toggle = useApp((s) => s.toggleHud);
  const info = data.districts[d];
  const flows = useMemo(() => {
    const incoming = data.layout.flows.filter((x) => x.from === d).sort((a, b) => b.weight - a.weight);
    const outgoing = data.layout.flows.filter((x) => x.to === d).sort((a, b) => b.weight - a.weight);
    return { incoming, outgoing };
  }, [data, d]);
  const worst = useMemo(() => {
    const idx: number[] = [];
    for (let i = 0; i < data.files.count; i++) if (data.files.district[i] === d && !(data.files.flags[i] & FLAG_DELETED)) idx.push(i);
    return idx.sort((a, b) => data.files.debt[b] - data.files.debt[a]).slice(0, 6);
  }, [data, d]);
  return (
    <HudWindow
      id="hud-inspector"
      title={info.name}
      hint="district"
      accent={info.color}
      expanded={expanded}
      onToggle={() => toggle('inspector')}
      actions={<CloseBtn />}
    >
      <div className="hud-wrap">
        <Chip k="files" v={fmtNum(info.fileCount)} />
        <Chip k="lines" v={fmtNum(info.loc)} />
        <Chip k="avg debt" v={`${Math.round(info.avgDebt)}`} />
        <Chip k="walls" v={Number.isNaN(info.coverage) ? 'unknown' : `${fmtPct(info.coverage)} intact`} />
        <Chip k="level" v={`${info.level}`} />
        <Chip k="language" v={info.language} />
      </div>
      <div style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1.5 }}>
        Roads show supply routes: debt travels from the districts this one imports, colored by the debt it carries.
      </div>
      <div style={{ display: 'grid', gap: 3 }}>
        <span className="hud-label">imports from · {flows.incoming.length}</span>
        <div className="insp-list">
          {flows.incoming.slice(0, 8).map((x) => (
            <button key={`i${x.to}`} type="button" className="insp-link" onClick={() => selectDistrict(x.to)}>
              <i style={{ background: debtColor(x.debt) }} />
              <span>{data.districts[x.to].name}</span>
              <em>{Math.round(x.weight)}</em>
            </button>
          ))}
        </div>
        <span className="hud-label">supplies · {flows.outgoing.length}</span>
        <div className="insp-list">
          {flows.outgoing.slice(0, 8).map((x) => (
            <button key={`o${x.from}`} type="button" className="insp-link" onClick={() => selectDistrict(x.from)}>
              <i style={{ background: debtColor(x.debt) }} />
              <span>{data.districts[x.from].name}</span>
              <em>{Math.round(x.weight)}</em>
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: 'grid', gap: 3 }}>
        <span className="hud-label">highest debt</span>
        <div className="insp-list">
          {worst.map((b) => (
            <button key={b} type="button" className="insp-link" onClick={() => selectBuilding(b)} title={data.files.paths[b]}>
              <i style={{ background: debtColor(data.files.debt[b]) }} />
              <span>{data.files.paths[b].slice(info.path.length + 1) || data.files.paths[b]}</span>
              <em>{Math.round(data.files.debt[b])}</em>
            </button>
          ))}
        </div>
      </div>
    </HudWindow>
  );
}

function CloseBtn() {
  return (
    <button type="button" className="hud-icon-btn" title="Close (Esc)" aria-label="Close inspector" onClick={clearSelection}>
      ✕
    </button>
  );
}

/** Blast Radius tools: dependencies stay hidden until the player spends a probe; marks build the prediction. */
function BlastTools({ data, b, deps }: { data: CityData; b: number; deps: { b: number; kind: number }[] }) {
  const s = useApp((st) => st.session);
  if (!s || s.puzzle.kind !== 'blast-radius') return null;
  if (isEpicenter(b))
    return (
      <div className="puzzle-note" data-testid="blast-tools">
        ⚡ <b>Epicenter</b>: this is the file that changes. Find every building its change touches.
      </div>
    );
  const marked = s.marks.includes(b);
  const probed = s.probes.includes(b);
  const left = probesLeft(s);
  const epiId = s.puzzle.blastRadius.fileId;
  const reach = knownReach(s, data);
  return (
    <div className="puzzle-tools" data-testid="blast-tools">
      <div className="hud-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className={`hud-btn${marked ? '' : ' hud-btn--primary'}`} onClick={() => toggleMark(b)} data-testid="mark-building">
          {marked ? '✓ marked · unmark' : '✚ mark as affected'} <span className="kbd">M</span>
        </button>
        {!probed ? (
          <button type="button" className="hud-btn" disabled={!left} onClick={() => probe(b)} data-testid="probe-building">
            🔍 probe <span className="kbd">P</span> · {left} left
          </button>
        ) : null}
      </div>
      {probed ? (
        <div style={{ display: 'grid', gap: 3 }} data-testid="probe-result">
          {reach.has(b) ? <span className="puzzle-note">⚡ Evidence: this building depends on the epicenter (directly or through probed buildings).</span> : null}
          <span className="hud-label">depends on · {deps.length}</span>
          <div className="insp-list">
            {deps.map((d) => {
              const isEpi = data.files.ids[d.b] === epiId;
              const reaches = reach.has(d.b);
              const isMarked = s.marks.includes(d.b);
              return (
                <button key={d.b} type="button" className="insp-link" data-hit={reaches} onClick={() => selectBuilding(d.b)} title={data.files.paths[d.b]}>
                  <i style={{ background: reaches ? '#ff3d9a' : isMarked ? '#ffb020' : '#56607a' }} />
                  <span>{data.files.paths[d.b]}</span>
                  <em>{isEpi ? '⚡ epicenter' : reaches ? '⚡ reaches it' : isMarked ? '✓ marked' : d.kind === 1 ? 'tests it' : ''}</em>
                </button>
              );
            })}
            {!deps.length ? <span className="hud-label">depends on nothing in this city</span> : null}
          </div>
        </div>
      ) : (
        <span className="hud-label">dependencies hidden · probe to see what this building depends on</span>
      )}
    </div>
  );
}

/**
 * The building's facade, floor by floor: one band per function (bottom = line 1). Hovering a row lights its band
 * on the building; clicking goes inside straight to that function's floor.
 */
function Floors({ data, b }: { data: CityData; b: number }) {
  const s = data.symbols;
  const rows = useMemo(() => {
    const out: number[] = [];
    for (let k = s.offset[b]; k < s.offset[b + 1]; k++) if (s.flags[k] & SYM_LEAF) out.push(k);
    return out;
  }, [s, b]);
  useEffect(() => () => getEngine()?.highlightSymbol(b, null), [b]);
  if (!rows.length) return null;
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span className="hud-label hud-row hud-row--between" title="Facade bands read bottom-up: line 1 is at street level">
        <span>functions · {rows.length} facade bands</span>
        <span>cov · cx</span>
      </span>
      <div className="insp-list" data-testid="floors">
        {rows.map((k) => {
          const cov = s.coverage[k];
          const p = s.parent[k];
          return (
            <button
              key={k}
              type="button"
              className="insp-link"
              title={`lines ${s.start[k]}–${s.end[k]}${s.flags[k] & SYM_UNUSED ? ' · unused' : ''}${s.lint[k] ? ` · ${s.lint[k]} lint` : ''}${s.todos[k] ? ` · ${s.todos[k]} TODO` : ''} — click to go inside`}
              onMouseEnter={() => getEngine()?.highlightSymbol(b, k)}
              onMouseLeave={() => getEngine()?.highlightSymbol(b, null)}
              onClick={() => enterBuilding(b, { symbolId: s.ids[k] })}
            >
              <i style={{ background: coverageColor(cov) }} />
              <span style={s.flags[k] & SYM_UNUSED ? { textDecoration: 'line-through', opacity: 0.7 } : undefined}>{p >= 0 ? `${s.names[p]}.${s.names[k]}` : s.names[k]}</span>
              <em>
                {Number.isNaN(cov) ? '—' : fmtPct(cov)} · {Math.round(s.complexity[k])}
              </em>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Chip({ k, v }: { k: string; v: string }) {
  return (
    <span className="hud-chip">
      <span className="hud-chip__k">{k}</span> {v}
    </span>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <>
      <span style={{ color: 'var(--muted)' }}>{label}</span>
      <span className="hud-bar">
        <span style={{ width: `${value}%`, background: debtColor(value) }} />
      </span>
      <span style={{ textAlign: 'right' }}>{Math.round(value)}</span>
    </>
  );
}

function Symptoms({ bits }: { bits: number }) {
  const list = SYMPTOMS.filter((s) => bits & (1 << s.bit));
  const guarded = (bits & SYMPTOM_GUARDED) !== 0;
  if (!list.length && !guarded) return null;
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span className="hud-label">visible symptoms</span>
      <div className="insp-sym">
        {guarded ? (
          <>
            <span>🛡️</span>
            <span>Guarded — shield emblem (coverage ≥ 60%)</span>
          </>
        ) : null}
        {list.map((s) => (
          <SymptomRow key={s.bit} label={s.label} visual={s.visual} kind={s.kind} />
        ))}
      </div>
    </div>
  );
}

const SYMPTOM_ICON: Record<string, string> = {
  complexity: '⚡',
  duplication: '🏚️',
  todos: '⚠️',
  outdatedDeps: '🔩',
  lint: '🌿',
  missingTests: '🚫',
  smells: '🕳️',
};

function SymptomRow({ label, visual, kind }: { label: string; visual: string; kind: string }) {
  return (
    <>
      <span>{SYMPTOM_ICON[kind] ?? '•'}</span>
      <span>
        {label} <span style={{ color: 'var(--muted)' }}>— {visual}</span>
      </span>
    </>
  );
}

function LinkList({ title, items, data }: { title: string; items: { b: number; w: number }[]; data: CityData }) {
  if (!items.length) return null;
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span className="hud-label">{title}</span>
      <div className="insp-list">
        {items.slice(0, 30).map((x) => (
          <button key={x.b} type="button" className="insp-link" onClick={() => selectBuilding(x.b)} title={data.files.paths[x.b]}>
            <i style={{ background: debtColor(data.files.debt[x.b]) }} />
            <span>{data.files.paths[x.b]}</span>
            <em>{Math.round(data.files.debt[x.b])}</em>
          </button>
        ))}
      </div>
    </div>
  );
}

function Sparkline({ points }: { points: { t: number; debt: number; loc: number }[] }) {
  const w = 300;
  const h = 40;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t || t0 + 1;
  const maxLoc = Math.max(1, ...points.map((p) => p.loc));
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * (w - 4) + 2;
  const debtPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${(h - 2 - (p.debt / 100) * (h - 4)).toFixed(1)}`).join(' ');
  const locPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${(h - 2 - (p.loc / maxLoc) * (h - 4)).toFixed(1)}`).join(' ');
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <div className="hud-label hud-row hud-row--between">
        <span>
          history · <span style={{ color: '#f87171' }}>debt</span> / <span style={{ color: '#7fd4ff' }}>lines</span>
        </span>
        <span>{points.length} changes</span>
      </div>
      <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Debt and size history">
        <path d={locPath} fill="none" stroke="#7fd4ff" strokeWidth="1.2" opacity="0.8" />
        <path d={debtPath} fill="none" stroke="#f87171" strokeWidth="1.6" />
      </svg>
    </div>
  );
}
