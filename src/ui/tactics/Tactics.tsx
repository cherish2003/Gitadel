import { useEffect, useRef, useState } from 'react';
import { events, generateSource, moves, newMatch, outcome, preview, resolve, unavailable, type Move } from '../../game/tactics/rules';
import { runTactics } from '../../app/tactics-runner';
import './tactics.css';

export function Tactics({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [match, setMatch] = useState(newMatch);
  const [selected, setSelected] = useState<Move | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [showCode, setShowCode] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => active.current?.abort();
  }, []);
  const result = outcome(match);
  const last = match.history.at(-1);
  const event = events[review && last ? last.round : Math.min(match.round, 2)];
  const draft = selected ? preview(match, selected) : match.design;
  const source = generateSource(draft).split('\n');
  const oldLines = new Set(generateSource(match.design).split('\n'));
  async function commit() {
    if (!selected || busy) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError('');
    try {
      const report = await runTactics(draft, match.round, controller.signal);
      if (controller.signal.aborted) return;
      setMatch(resolve(match, selected, report)); setSelected(null); setReview(true);
    } catch (err) { if (!controller.signal.aborted) setError((err as Error).message); }
    finally { if (!controller.signal.aborted) { setBusy(false); active.current = null; } }
  }
  return <dialog ref={dialog} className="tactics" aria-labelledby="tactics-title" onCancel={onClose} onClose={onClose} onKeyDown={(e) => e.stopPropagation()}>
    <header className="tactics-header"><div><small>GITADEL / TACTICAL CODING / v1.1 PREVIEW</small><h1 id="tactics-title">Hold the storefront</h1></div><button onClick={onClose} aria-label="Close tactical match">Close ✕</button></header>
    <p className="tactics-intro">You choose the engineering moves. Gitadel builds and checks the practice service. Survive three events with trust remaining and pass every final check.</p>
    <div className="tactics-stats"><strong>Effort {match.budget} / 6</strong><strong>Trust {match.health} / 3</strong><strong>{result === 'playing' ? `Turn ${Math.min(match.round + (review ? 0 : 1), 3)} / 3` : result === 'won' ? 'Victory' : 'Match lost'}</strong><span>One move per event · failed event costs 1 trust</span></div>
    <ol className="tactics-roadmap">{events.map((e, i) => <li key={e.title} data-current={e === event}><span>{i + 1}</span>{e.title}<small>{match.history[i] ? match.history[i].report.passed ? '✓ held' : '✕ damaged' : 'upcoming'}</small></li>)}</ol>
    <div className="tactics-layout"><main>
      <section className="tactics-event"><small>CURRENT PRESSURE</small><h2>{event.title}</h2><p>{event.brief}</p><strong>{event.threat}</strong></section>
      <section aria-label="Service board" className="tactics-board">
        {(['Gateway', 'Cache', 'Catalog'] as const).map((zone, i) => <div className="tactics-piece" key={zone} data-selected={moves.find((m) => m.id === selected)?.zone === zone}>
          <span className="tactics-piece-icon">{['♜', '♞', '♟'][i]}</span><h3>{zone}</h3><p>{zone === 'Gateway' ? draft.isolate ? 'Tenant-scoped keys' : 'Shared identifiers' : zone === 'Cache' ? draft.cache ? draft.invalidate ? 'Cache + invalidation' : 'Cache · freshness risk' : 'No cache' : draft.index ? 'Indexed lookups' : 'Sequential scans'}</p><small>{i === 0 ? 'request →' : i === 1 ? 'lookup →' : 'response ↩'}</small>
        </div>)}
      </section>
      {!review && result === 'playing' && <section aria-label="Engineering moves"><h2>Choose your move</h2><div className="tactics-moves">{moves.map((move) => {
        const reason = unavailable(match, move.id);
        return <button key={move.id} disabled={!!reason || busy} aria-pressed={selected === move.id} onClick={() => { setSelected(move.id); setError(''); }}><strong>{move.title}<span>{move.cost} effort</span></strong><p>{move.detail}</p><small>{reason ?? `Deploy to ${move.zone}`}</small></button>;
      })}</div><div className="tactics-action"><button className="tactics-primary" disabled={!selected || busy} onClick={() => void commit()}>{busy ? 'Building and checking…' : 'Commit move & face event'}</button><span>{selected ? `${moves.find((m) => m.id === selected)!.title} selected. Preview before committing.` : 'Select a move to preview the board and generated code.'}</span></div></section>}
      {review && last && <section className="tactics-report" aria-label="Move outcome"><h2 role="status">{result === 'won' ? 'Victory — storefront secured' : result === 'lost' ? 'Defeat — the final contract failed' : last.report.passed ? 'Position held' : 'Pressure broke through · −1 trust'}</h2><ul>{last.report.checks.map((c) => <li key={c.name} data-pass={c.passed}><strong>{c.passed ? '✓' : '✕'} {c.name}</strong><p>{c.detail}</p></li>)}</ul><p>{event.lesson}</p>{result === 'playing' ? <button className="tactics-primary" onClick={() => setReview(false)}>Next event</button> : <><p>{result === 'won' ? `Achievement: ${match.health === 3 ? 'Unbroken defense' : 'Recovery architect'} · ${match.budget} effort saved. Try the other read strategy next match.` : 'Review your moves, then try a different investment order.'}</p><button onClick={() => { setMatch(newMatch()); setReview(false); setSelected(null); setError(''); }}>Play again</button></>}</section>}
      {error && <p role="alert">{error}</p>}
    </main><aside>
      <section className="tactics-inspect"><h2>Code follows your strategy</h2><p>Generated locally from bounded move templates. Checks execute this code in a worker. No AI service or repository edits are involved.</p><button aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>{showCode ? 'Hide generated code' : 'Inspect generated code'}</button>{showCode && <pre aria-label="Generated service code">{source.map((line, i) => <span key={i} data-new={!oldLines.has(line)}>{line}{'\n'}</span>)}</pre>}</section>
      <section><h2>Move history</h2>{match.history.length === 0 ? <p>Your opening move sets the strategy.</p> : <ol className="tactics-history">{match.history.map((turn) => <li key={turn.round}><strong>{moves.find((m) => m.id === turn.move)!.title}</strong><p>{events[turn.round].title} · {turn.report.passed ? 'held' : '−1 trust'} · {turn.report.operations} operations</p><details><summary>Review code at this move</summary><pre>{turn.source}</pre></details></li>)}</ol>}</section>
      <small>Authored training match. Effort and trust are game rules; catalog operation counts and correctness are measured by running the generated service. This is not a production latency benchmark.</small>
    </aside></div>
  </dialog>;
}
