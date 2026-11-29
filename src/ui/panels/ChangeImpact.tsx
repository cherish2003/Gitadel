import { useMemo, useState } from 'react';
import { selectBuilding } from '../../app/actions';
import { EdgeKindCode, FLAG_DELETED, FLAG_SYNTHETIC, type CityData } from '../../engine/data/types';
import { formatChangeImpact, traceChangeImpact, type ImpactPath, type IncomingLink } from '../../review/impact';

export function ChangeImpactPanel({ data, building }: { data: CityData; building: number }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="change-impact" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Change impact</summary>
      {open ? <ChangeImpactReport data={data} building={building} /> : null}
    </details>
  );
}

function ChangeImpactReport({ data, building }: { data: CityData; building: number }) {
  const impact = useMemo(() => {
    const { edges, files } = data;
    const incoming = (dependency: number): IncomingLink<number>[] => {
      const links: IncomingLink<number>[] = [];
      for (let i = edges.inOffset[dependency]; i < edges.inOffset[dependency + 1]; i++) {
        const edge = edges.inEdges[i];
        const from = edges.from[edge];
        if (files.flags[from] & (FLAG_DELETED | FLAG_SYNTHETIC)) continue;
        const kind = edges.kind[edge];
        if (kind === EdgeKindCode.Import || kind === EdgeKindCode.Test) {
          links.push({ from, kind: kind === EdgeKindCode.Import ? 'import' : 'test' });
        }
      }
      return links;
    };
    return traceChangeImpact(building, incoming, (file) => files.paths[file]);
  }, [data, building]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([formatChangeImpact(impact)], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'gitadel-change-review.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <div className="change-impact-report" data-testid="change-impact-report">
      <ImpactList label="Dependents" entries={impact.dependents} total={impact.dependentCount} />
      <ImpactList label="Candidate tests" entries={impact.tests} total={impact.testCount} />
      <p>Based on static imports and inferred test links.</p>
      <button type="button" className="hud-btn" onClick={download}>Download review checklist</button>
    </div>
  );
}

function ImpactList({ label, entries, total }: { label: string; entries: ImpactPath<number>[]; total: number }) {
  return (
    <section>
      <h3 className="hud-label">{label} ({total})</h3>
      {entries.length ? (
        <ul className="insp-list">
          {entries.map(({ file, path }) => (
            <li key={file}>
              <button type="button" onClick={() => selectBuilding(file)}>{path[0]}</button>
              <span>{path.slice(1).map((part) => ` → ${part}`).join('')}</span>
            </li>
          ))}
        </ul>
      ) : <p>No links in this model.</p>}
      {entries.length < total ? <p>Showing the {entries.length} closest.</p> : null}
    </section>
  );
}
