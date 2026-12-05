"""Private local runner for the fixed shipping workshop. No repository scripts run on the host."""
import argparse, base64, json, pathlib, signal, subprocess, tempfile, time, uuid
from contextlib import contextmanager

IMAGE = 'node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54'
FILES = ('package.json','package-lock.json','service.ts','service.test.ts')
PREFIX = 'fixtures/workshop/'

def git(repo,*args):
    return subprocess.check_output(['git','-C',str(repo),'-c','core.hooksPath=/dev/null',*args],timeout=30)

@contextmanager
def checkout(repo,ref):
    sha=git(repo,'rev-parse','--verify','--end-of-options',ref+'^{commit}').decode().strip()
    with tempfile.TemporaryDirectory(prefix='gitadel-run-') as tmp:
        work=pathlib.Path(tmp)/'pinned'
        git(repo,'worktree','add','--detach','--no-checkout',str(work),sha)
        try:
            files={}
            for name in FILES:
                spec=sha+':'+PREFIX+name
                if int(git(work,'cat-file','-s',spec))>65536: raise ValueError('Workshop file exceeds 64 KiB')
                files[name]=git(work,'cat-file','blob',spec).decode()
            yield sha,files
        finally: git(repo,'worktree','remove','--force',str(work))

# The trusted harness decodes only fixed filenames, then runs fixed commands in tmpfs.
HARNESS="""
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
let data=''; for await(const chunk of process.stdin)data+=chunk;
const files=JSON.parse(data);
for(const name of ['package.json','package-lock.json','service.ts','service.test.ts']) fs.writeFileSync(name,files[name]);
function run(command,args){const r=spawnSync(command,args,{encoding:'utf8',timeout:10000,maxBuffer:256000});console.log(JSON.stringify({command,args,status:r.status,stdout:r.stdout?.slice(-12000),stderr:r.stderr?.slice(-4000)}));if(r.status!==0)process.exit(1);}
run('npm',['ci','--offline','--ignore-scripts','--no-audit','--no-fund']);
run('node',['--input-type=module','-e', "import {stripTypeScriptTypes} from 'node:module';import fs from 'node:fs';fs.writeFileSync('built.mjs',stripTypeScriptTypes(fs.readFileSync('service.ts','utf8')))"]);
run('node',['--check','built.mjs']);
run('node',['--test','--experimental-test-coverage','service.test.ts']);
run('node',['--input-type=module','-e',"import {shipping} from './built.mjs';const start=performance.now();let sum=0;for(let i=0;i<100000;i++)sum+=shipping(i%100);console.log(JSON.stringify({iterations:100000,ms:performance.now()-start,sum}))"]);
"""
def execute(files,sha,timeout=45):
    name='gitadel-workshop-'+uuid.uuid4().hex
    args=['docker','run','--rm','--name',name,'--label','gitadel.workshop=1','--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--memory=256m','--memory-swap=256m','--cpus=1','--pids-limit=64','--ulimit','fsize=8388608:8388608','--tmpfs','/work:rw,nosuid,nodev,size=32m,mode=1777','--tmpfs','/tmp:rw,nosuid,nodev,size=16m,mode=1777','--log-driver=none','--user','65534:65534','--workdir=/work','-e','HOME=/tmp','-i',IMAGE,'node','--input-type=module','-e',HARNESS]
    start=time.monotonic()
    try:
        p=subprocess.run(args,input=json.dumps(files),text=True,capture_output=True,timeout=timeout)
        return dict(revision=sha,image=IMAGE,success=p.returncode==0,seconds=round(time.monotonic()-start,3),logs=p.stdout[-32000:],error=p.stderr[-4000:])
    finally: subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('repo');parser.add_argument('ref',default='HEAD',nargs='?')
    args=parser.parse_args()
    signal.signal(signal.SIGTERM,lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    with checkout(args.repo,args.ref) as (sha,files): receipt=execute(files,sha)
    print(json.dumps(receipt,indent=2));raise SystemExit(0 if receipt['success'] else 1)
