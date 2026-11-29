import type { ReactNode } from 'react';

const KEYWORDS = new Set(
  (
    'abstract as async await break case catch class const continue def defer default delete do elif else enum except export extends false ' +
    'final finally fn for from func go if impl import in instanceof interface is let lambda match mod mut new nil none null package pass ' +
    'private protected pub public raise return self static struct super switch this throw throws true try type typeof undefined use var ' +
    'void while with yield None True False'
  ).split(' '),
);

/** Tiny syntax colouring for one line of code (comments, strings, numbers, keywords, calls). */
export function highlight(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<span key={k++} className="tok-c">{m[1]}</span>);
    else if (m[2]) out.push(<span key={k++} className="tok-s">{m[2]}</span>);
    else if (m[3]) out.push(<span key={k++} className="tok-n">{m[3]}</span>);
    else if (KEYWORDS.has(m[4])) out.push(<span key={k++} className="tok-k">{m[4]}</span>);
    else if (text[re.lastIndex] === '(') out.push(<span key={k++} className="tok-f">{m[4]}</span>);
    else out.push(m[4]);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export const fmtHits = (h: number) => (h >= 1e6 ? `${(h / 1e6).toFixed(1)}M` : h >= 1e3 ? `${(h / 1e3).toFixed(1)}k` : `${h}`);
