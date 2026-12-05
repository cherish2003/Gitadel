import {execFileSync} from 'node:child_process';
import {analyzeRevision} from '../analyze-revision';
import {saveReport,type Finding} from './report';
export async function compare(directory:string,base:string,head:string) {
 const git=(...args:string[])=>execFileSync('git',['-C',directory,...args],{encoding:'utf8',maxBuffer:32*1024*1024});
 const before=await analyzeRevision(directory,base),after=await analyzeRevision(directory,head);
 const a=before.world.revision!,b=after.world.revision!;
 const fields=git('diff','--name-status','--no-ext-diff','-M100%','-z',a,b,'--').split('\0');
 const findings:Finding[]=[];const renames=new Map<string,string>();
 for(let i=0;i<fields.length && fields[i];){
  const status=fields[i++],old=fields[i++],path=status.startsWith('R')?fields[i++]:old;
  if(status==='R100') renames.set(old,path);
  findings.push({group:'Git changes',title:path,evidence:status+' '+old+(path!==old?' → '+path:''),interpretation:'Committed tree difference.'});
 }
 const oldFiles=new Map(before.model.files.map(f=>[renames.get(f.id.slice(2))??f.id.slice(2),f]));
 for(const f of after.model.files){
  const path=f.id.slice(2),prior=oldFiles.get(path);
  if(prior && prior.complexity!==f.complexity)findings.push({group:'Complexity',title:path,evidence:prior.complexity+' → '+f.complexity,interpretation:'Analyzer complexity at the two pinned revisions; unsupported grammars can use estimates.'});
 }
 const keyed=(world:typeof before.world,old:boolean)=>new Map(world.entities.map(e=>{
  const path=e.evidence.source.path; const dest=old?(renames.get(path)??path):path;
  const identity=e.id.startsWith('s:')?JSON.parse(e.id.slice(2))[1]:e.kind;
  return [JSON.stringify([dest,e.kind,identity]),e] as const;
 }));
 const texts=new Map<string,string[]>();
 function body(rev:string,e:typeof before.world.entities[number]|undefined){
  const source=e?.evidence.source;if(!source?.lines)return;
  const spec=rev+':'+source.path;
  if(!texts.has(spec))texts.set(spec,git('cat-file','blob',spec).split('\n'));
  return texts.get(spec)!.slice(source.lines[0]-1,source.lines[1]).join('\n');
 }
 const lhs=keyed(before.world,true),rhs=keyed(after.world,false);
 for(const key of new Set([...lhs.keys(),...rhs.keys()])){
  const l=lhs.get(key),r=rhs.get(key),e=r??l!;
  const cite=(x:typeof e|undefined)=>x?x.evidence.source.path+':'+(x.evidence.source.lines?.join('-')??'tree'):'absent';
  const changed=l&&r&&body(a,l)!==body(b,r);
  if(!l||!r||cite(l)!==cite(r)||changed)findings.push({group:'Entity changes',title:e.kind+' · '+e.name,evidence:cite(l)+' → '+cite(r),interpretation:changed?'Declaration source changed.':l&&r?'Source location changed.':'Identity present on one side.'});
 }
 const relations=(world:typeof before.world)=>new Set(world.relationships.map(r=>JSON.stringify([r.from,r.kind,r.to])));
 const first=relations(before.world),last=relations(after.world);
 for(const edge of new Set([...first,...last]))if(first.has(edge)!==last.has(edge))findings.push({group:'Graph changes',title:last.has(edge)?'Added relationship':'Removed relationship',evidence:edge,interpretation:'Static graph identifiers at each revision; renames can change edge IDs.'});
 const history=git('log','--first-parent','--reverse','--format=%H%x09%s','--name-only',a+'..'+b,'--').trim().split(/\n(?=[0-9a-f]{40}\t)/);
 const pairs=new Map<string,number>();
 for(const commit of history.filter(Boolean)){
  const [message,...lines]=commit.split('\n'),paths=lines.filter(Boolean);
  findings.push({group:'Evolution replay',title:message.slice(41),evidence:message.slice(0,40)+'\n'+paths.join('\n'),interpretation:'First-parent commit and changed paths.'});
  if(paths.length<=50)for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){const k=JSON.stringify([paths[i],paths[j]].sort());pairs.set(k,(pairs.get(k)??0)+1);}
 }
 for(const [pair,n] of [...pairs].sort((a,b)=>b[1]-a[1]).slice(0,50))if(n>=2)findings.push({group:'Historical coupling',title:pair,evidence:n+' shared commits',interpretation:'Observed co-change in this range; commits touching over 50 paths excluded. Architectural coupling is uncertain.'});
 return {a,b,before,after,findings};
}
export async function timeReport(dir:string,base:string,head:string,out:string){const {a,b,findings}=await compare(dir,base,head);saveReport(out,'Timekeeper',a+' → '+b,findings);}
