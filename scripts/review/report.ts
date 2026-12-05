import { writeFileSync } from 'node:fs';
export interface Finding { title:string; evidence:string; interpretation:string; group:string }
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function saveReport(path:string,title:string,subtitle:string,findings:Finding[]) {
 const groups=new Map<string,Finding[]>(); for(const f of findings){const list=groups.get(f.group) ?? [];list.push(f);groups.set(f.group,list);}
 const body=Array.from(groups,([group,items])=>`<details open><summary>${escape(group)} <b>${items.length}</b></summary><ol>${items.map(f=>`<li><strong>${escape(f.title)}</strong><pre>${escape(f.evidence)}</pre><p>${escape(f.interpretation)}</p></li>`).join('')}</ol></details>`).join('');
 writeFileSync(path,`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>*{box-sizing:border-box}body{background:#11232a;color:#e6efe9;font:16px/1.5 system-ui;margin:auto;max-width:900px;padding:4vw}h1{font-size:clamp(2rem,5vw,4rem);margin:.4em 0}details{background:#1d343d;margin:1em 0;border-radius:12px;padding:1em}summary{cursor:pointer;font-weight:bold;color:#9ce1ca}li{padding:1em;border-bottom:1px solid #526975}pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#f3d699}b{float:right}</style><h1>${escape(title)}</h1><p>${escape(subtitle)}</p>${body || '<p>No changes found.</p>'}</html>`);
}
