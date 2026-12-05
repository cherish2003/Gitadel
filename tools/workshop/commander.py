"""Run a scoped move and review the exact verified change in the terminal."""
import argparse, difflib, hashlib, json, pathlib, signal, subprocess, sys, time
from dashboard import render
from runtime import PREFIX, checkout, execute, git

MOVES={
 'scout':('service.ts','Inspect the delivery threshold and execute the baseline.'),
 'fortify':('service.test.ts','Add a regression check for paid orders below the threshold.'),
 'repair':('service.ts','Make the €50 threshold inclusive and verify neighboring inputs.')}
CHECK="\ntest('paid orders below 50',()=>assert.equal(shipping(49),5));\n"
def plan(kind,files):
    if kind=='scout': return files['service.ts']
    if kind=='fortify':
        if CHECK in files['service.test.ts']:raise ValueError('Boundary test already installed')
        return files['service.test.ts']+CHECK
    old=files['service.ts']
    if old.count('total > 50')!=1:raise ValueError('Expected one strict shipping boundary')
    return old.replace('total > 50','total >= 50')

def verify(kind,files,sha):
    result=execute(files,sha)
    if not result['success'] or kind=='scout':return [result]
    proof=dict(files)
    if kind=='repair':
        proof['service.test.ts']+="\ntest('acceptance boundary',()=>{assert.equal(shipping(49),5);assert.equal(shipping(50),0);assert.equal(shipping(51),0)});"
        second=execute(proof,sha)
    else:
        proof['service.ts']="export function shipping(total:number){return 0;}"
        second=execute(proof,sha)
        second['mutation_detected']=any(x.get('args',[])[:1]==['--test'] and x.get('status')==1 for x in map(json.loads,second['logs'].splitlines()))
    return [result,second]

def move(repo,kind,receipt,proposal=None,agent=None,input_fn=input):
    if receipt.exists(): raise ValueError('Select a new receipt filename')
    target,intent=MOVES[kind];path=PREFIX+target
    record=dict(move=kind,intent=intent,target=path,budget='45 seconds per isolated check',history=[],agent=agent)
    def state(name):
        record['history'].append(dict(state=name,utc=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())))
        receipt.write_text(json.dumps(record,indent=2));render(receipt,record);print(name,flush=True)
    state('Proposed')
    try:
        with checkout(repo,'HEAD') as (sha,files):
            record['revision']=sha
            if git(repo,'status','--porcelain','--',path).strip():raise ValueError('Target has local changes')
            old=files[target];new=proposal if proposal is not None else plan(kind,files)
            if len(new.encode())>65536 or (kind=='scout' and new!=old):raise ValueError('Proposal exceeds scope')
            if kind=='fortify' and not new.startswith(old):raise ValueError('Existing tests must be preserved')
            if kind!='scout' and old==new:raise ValueError('No change proposed')
            state('Validated'); patch=''.join(difflib.unified_diff(old.splitlines(True),new.splitlines(True),'a/'+path,'b/'+path))
            record.update(patch=patch,change=dict(entity='f:'+path,before=hashlib.sha256(old.encode()).hexdigest(),after=hashlib.sha256(new.encode()).hexdigest()))
            state('Planned');state('Executing'); files[target]=new;state('Verifying')
            results=verify(kind,files,sha);record['verification']=results
            if not results[0]['success'] or not all(r.get('mutation_detected',r['success']) for r in results[1:]):raise ValueError('Verification failed')
            print(intent,patch or 'Read-only observation. Baseline passed.',sep='\n')
            state('Awaiting approval')
            if input_fn('Type APPLY to accept this verified move: ').strip()!='APPLY':state('Rejected');return
            if git(repo,'rev-parse','HEAD').decode().strip()!=sha or git(repo,'status','--porcelain','--',path).strip():raise ValueError('Baseline changed during review')
            if patch:
                subprocess.run(['git','-C',str(repo),'apply','--whitespace=nowarn','-'],input=patch.encode(),check=True)
            state('Applied')
    except (KeyboardInterrupt,EOFError):state('Cancelled');raise
    except Exception as ex:record['error']=str(ex);state('Failed');raise

def rollback(repo,receipt,input_fn=input):
    rec=json.loads(receipt.read_text());kind=rec['move'];path=PREFIX+MOVES[kind][0]
    if rec['history'][-1]['state']!='Applied' or not rec['patch']:raise ValueError('No applied patch')
    if git(repo,'rev-parse','HEAD').decode().strip()!=rec['revision']:raise ValueError('Revision changed')
    if input_fn('Type ROLLBACK to reverse the scoped patch: ')!='ROLLBACK':return
    subprocess.run(['git','-C',str(repo),'apply','--reverse','--include='+path,'-'],input=rec['patch'].encode(),check=True)
    rec['history'].append({'state':'Rolled back','utc':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())});receipt.write_text(json.dumps(rec,indent=2));render(receipt,rec)
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('repo');parser.add_argument('kind',choices=[*MOVES,'rollback']);parser.add_argument('receipt',type=pathlib.Path);args=parser.parse_args()
    signal.signal(signal.SIGTERM,lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    if args.kind=='rollback':rollback(args.repo,args.receipt)
    else:move(args.repo,args.kind,args.receipt)
