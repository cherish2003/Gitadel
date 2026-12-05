import { useEffect, useMemo, useRef, useState } from 'react';
import { parseWorld, type WorldSnapshot, type SourceReference } from '../contract/world';
import { navigationIndex } from '../world/navigation';
import { useApp } from '../app/store';
import { enterBuilding } from '../app/actions';
import './cartographer.css';

export function Cartographer({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const ingest = useApp(s => s.ingest);
  const [sources, setSources] = useState<Record<string,string>>({});
  const [world, setWorld] = useState(ingest?.world);
  const [notice, setNotice] = useState(ingest?.worldUrl ? 'Loading semantic snapshot…' : 'Open a Genesis world JSON or analyze a repository to explore its source.');
  useEffect(() => {
    ref.current?.showModal();
    if (!ingest?.worldUrl) return;
    const controller = new AbortController();
    void fetch(ingest.worldUrl, { signal: controller.signal }).then(async r => {
      if (!r.ok) throw new Error('Semantic snapshot unavailable for this saved city.');
      const snapshot = parseWorld(await r.json());
      if (!controller.signal.aborted) setWorld(snapshot);
    }).catch((e: Error) => { if (!controller.signal.aborted) setNotice(e.message); });
    return () => controller.abort();
  }, [ingest]);
  return <dialog ref={ref} className="cartographer" aria-label="Cartographer" onCancel={close} onKeyDown={e => e.stopPropagation()}>
    <header><h2>Cartographer</h2><button onClick={close}>Close</button></header>
    {world ? <Explorer world={world} sources={sources} close={close} /> : <><p role="status">{notice}</p><button onClick={async () => {
      try {
        const r = await fetch('/cartographer/sample.json');
        if (!r.ok) throw new Error();
        const sample = await r.json();
        setSources(sample.sources); setWorld(parseWorld(sample.world));
      } catch { setNotice('The offline example could not be loaded.'); }
    }}>Explore Gitadel source sample</button><label>Open world snapshot <input type="file" accept=".json" onChange={async e => {
      const file = e.target.files?.[0]; if (!file) return;
      try { if (file.size > 64 * 1024 * 1024) throw new Error('Snapshot exceeds the 64 MiB import limit.');
        setWorld(parseWorld(JSON.parse(await file.text())));
      } catch { setNotice('Could not open this snapshot. Choose valid Genesis JSON under 64 MiB.'); }
    }}/></label></>}
  </dialog>;
}
function Explorer({ world, sources, close }: { sources: Record<string,string>; world: WorldSnapshot; close: () => void }) {
  const [excerpt, showExcerpt] = useState<SourceReference | null>(null);
  const city = useApp(s => s.data);
  const idx = useMemo(() => navigationIndex(world), [world]);
  const [id, select] = useState(() => world.entities.find(e => e.kind === 'repository')!.id);
  const [query, search] = useState('');
  const [direction, direct] = useState<'incoming'|'outgoing'>('outgoing');
  const [kind, filter] = useState('all');
  const [page, paginate] = useState(0);
  const key = 'gitadel.bookmarks.' + JSON.stringify([world.repository.owner, world.repository.name, world.revision]);
  const [pins, save] = useState<string[]>(() => {
    try { const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(raw) ? raw.filter(x => typeof x === 'string' && idx.entities.has(x)) : []; } catch { return []; }
  });
  const entity = idx.entities.get(id)!;
  const links = useMemo(() => (idx[direction].get(id) ?? []).filter(r => kind === 'all' || kind === r.kind), [idx,id,direction,kind]);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase(); if (!term) return [];
    const found = [];
    for (const e of world.entities) if ((e.name+' '+e.evidence.source.path).toLowerCase().includes(term)) {
      found.push(e); if (found.length === 50) break;
    }
    return found;
  }, [world, query]);
  const buildings = useMemo(() => new Map(city?.files.paths.map((path,i) => [path,i])), [city]);
  const attached = city?.repo.headSha && city.repo.headSha === world.revision && city.repo.name === world.repository.name && city.repo.owner === world.repository.owner;
  const building = attached ? buildings.get(entity.evidence.source.path) : undefined;
  const issues = useMemo(() => world.diagnostics.filter(d => d.fileId === 'f:'+entity.evidence.source.path), [world,entity]);
  function visit(target: string) { showExcerpt(null); select(target); paginate(0); search(''); }
  function citation(s: SourceReference) {
    const b = attached ? buildings.get(s.path) : undefined;
    const text = (s.path || '/') + (s.lines ? ' · L'+s.lines.join('–') : '');
    if (Object.hasOwn(sources,s.path)) return <button onClick={() => showExcerpt(s)}>{text}</button>;
    return b === undefined ? <code>{text}</code> : <button onClick={() => { close(); void enterBuilding(b, { line: s.lines?.[0] }); }}>{text}</button>;
  }
  return <><p>{world.repository.owner}/{world.repository.name} · {world.revision?.slice(0,12) ?? 'revision unknown'}</p>
    <label>Search entities <input value={query} onChange={e => search(e.target.value)} placeholder="Name or path"/></label>
    {query && <div aria-label="Search results">{matches.length === 0 && 'No matches'}{matches.map(e => <button key={e.id} onClick={() => visit(e.id)}>{e.kind} · {e.name} · {e.evidence.source.path}</button>)}{matches.length === 50 && 'Showing the first 50. Narrow your search.'}</div>}
    <label>Bookmarks <select aria-label="Bookmarks" value="" onChange={e => visit(e.target.value)}><option value="">Choose bookmark</option>{pins.map(p => <option key={p} value={p}>{idx.entities.get(p)?.name}</option>)}</select></label>
    <section><small>{entity.kind}</small><h3>{entity.name}</h3>{citation(entity.evidence.source)} <button onClick={() => {
      const next = pins.includes(id) ? pins.filter(p => p !== id) : [...pins,id]; save(next); try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* available for this session */ }
    }}>{pins.includes(id) ? 'Remove bookmark' : 'Bookmark entity'}</button>
    <p>Evidence: {entity.evidence.status} · {entity.evidence.basis}</p>
    {building !== undefined && city && <p>File complexity: {issues.some(d => d.reason === 'symbols-unavailable') ? 'unknown (parser unavailable)' : city.files.complexity[building]} · estimated independent execution paths across the file.</p>}
    {issues.slice(0,20).map((d,i) => <p key={i}>Analysis limit · {d.reason} {d.detail} {d.line && 'at line '+d.line}</p>)}</section>
    {excerpt && <section aria-label="Cited source"><h3>{excerpt.path}</h3><pre>{sources[excerpt.path].split('\n').slice((excerpt.lines?.[0] ?? 1)-1,excerpt.lines?.[1]).map((line,i) => ((excerpt.lines?.[0] ?? 1)+i)+'  '+line).join('\n')}</pre></section>}
    <h3>Relationships</h3><label>Direction <select value={direction} onChange={e => { direct(e.target.value as typeof direction); paginate(0); }}><option value="outgoing">Outgoing</option><option value="incoming">Incoming</option></select></label>
    <label>Relationship <select aria-label="Relationship" value={kind} onChange={e => { filter(e.target.value); paginate(0); }}>{['all','contains','imports','candidate-test'].map(k => <option key={k}>{k}</option>)}</select></label>
    {!links.length && <p>No recorded relationships for this filter.</p>}
    <ul>{links.slice(page,page+40).map((r,i) => { const target = idx.entities.get(direction === 'incoming' ? r.from : r.to)!; return <li key={i}><button onClick={() => visit(target.id)}>{target.kind} · {target.name}</button> {r.kind} · {r.evidence.status} · {r.evidence.basis} {citation(r.evidence.source)}</li>; })}</ul>
    {links.length > 40 && <><button disabled={!page} onClick={() => paginate(page-40)}>Previous</button> {page+1}–{Math.min(page+40,links.length)} of {links.length} <button disabled={page+40>=links.length} onClick={() => paginate(page+40)}>Next</button></>}
  </>;
}
