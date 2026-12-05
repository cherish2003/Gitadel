import {readFileSync} from 'node:fs';
import type {WorldSnapshot} from '../../src/contract/world';
import {compare} from './timekeeper';
import {saveReport,type Finding} from './report';

export function inspect(world:WorldSnapshot, changed:Set<string>, allowed:Set<string>|null,coverage:string) {
 const out:Finding[]=[];const adj=new Map<string,Set<string>>(),reverse=new Map<string,Set<string>>();
 const add=(m:Map<string,Set<string>>,a:string,b:string)=>{const set=m.get(a)??new Set();set.add(b);m.set(a,set);};
 for(const r of world.relationships){
  if(r.kind==='contains')continue;
  const cite=r.evidence.source.path+':'+(r.evidence.source.lines?.[0]??'file');
  if(r.kind==='candidate-test'||r.from.includes('.test.'))out.push({group:'Test links',title:r.from+' → '+r.to,evidence:cite,interpretation:r.evidence.basis+' · candidate relevance; execution unknown.'});
  if(r.kind!=='imports')continue;
  add(adj,r.from,r.to);add(reverse,r.to,r.from);
  const from=r.from.slice(2).split('/')[0],to=r.to.slice(2).split('/')[0];
  if(allowed && from!==to && !allowed.has(from+'>'+to))out.push({group:'Boundary review',title:from+' → '+to,evidence:cite+' → '+r.to,interpretation:'Static import crosses a boundary outside the supplied allowlist. Review this dependency.'});
 }
 const done=new Set<string>(),active=new Set<string>();
 for(const root of adj.keys()){
  if(done.has(root))continue;
  const stack=[{id:root,neighbors:[...(adj.get(root)??[])],i:0}];active.add(root);
  while(stack.length){const top=stack[stack.length-1],next=top.neighbors[top.i++];
   if(next===undefined){done.add(top.id);active.delete(top.id);stack.pop();continue;}
   if(active.has(next)){out.push({group:'Dependency cycles',title:'Review a cycle',evidence:stack.slice(stack.findIndex(s=>s.id===next)).map(s=>s.id).concat(next).join(' → '),interpretation:'Cycle in the statically resolved import graph. Runtime ordering is unknown.'});continue;}
   if(!done.has(next)){active.add(next);stack.push({id:next,neighbors:[...(adj.get(next)??[])],i:0});}
  }
 }
 const visited=new Set(changed),queue=[...changed];
 for(let i=0;i<queue.length;i++)for(const parent of reverse.get(queue[i])??[])if(!visited.has(parent)){visited.add(parent);queue.push(parent);out.push({group:'Potential blast radius',title:parent,evidence:parent+' imports '+queue[i],interpretation:'A dependency leads to changed code. Review its caller; failure is unverified.'});}
 const paths=new Set(world.entities.filter(e=>e.kind==='file').map(e=>e.evidence.source.path));
 for(const record of coverage.split('end_of_record')){
  const file=record.match(/^SF:(.+)$/m)?.[1]?.trim().replace(/^\.\//,'');if(!file)continue;
  const lines=[...record.matchAll(/^DA:(\d+),(\d+)/gm)];
  out.push({group:'Imported coverage',title:file,evidence:lines.filter(l=>Number(l[2])>0).length+' / '+lines.length+' recorded lines hit',interpretation:paths.has(file)?'Supplied LCOV observation. Verify that the report was produced at this revision.':'Unmatched LCOV path; cannot attach to this revision.'});
 }
 if(!coverage)out.push({group:'Coverage',title:'Unknown',evidence:'No LCOV supplied',interpretation:'Imports and test filenames do not establish execution.'});
 return out;
}
export async function intelligence(dir:string,base:string,head:string,out:string,lcov?:string,boundaries?:string) {
 const diff=await compare(dir,base,head);
 const changed=new Set(diff.findings.filter(f=>f.group==='Git changes').map(f=>'f:'+f.title));
 const findings=inspect(diff.after.world,changed,boundaries?new Set(boundaries.split(',')):null,lcov?readFileSync(lcov,'utf8'):'');
 const counts=new Map<string,number>();
 for(const entry of diff.findings.filter(f=>f.group==='Evolution replay'))for(const path of entry.evidence.split('\n').slice(1))counts.set(path,(counts.get(path)??0)+1);
 for(const [path,count] of [...counts].sort((a,b)=>b[1]-a[1]).slice(0,10))findings.push({group:'Change hotspots',title:path,evidence:count+' commits in the selected range',interpretation:'Frequently edited in the selected first-parent history. Consider reviewing ownership and tests.'});
 saveReport(out,'Citadel engineering review',diff.a+' → '+diff.b,[...findings,...diff.findings]);
}
