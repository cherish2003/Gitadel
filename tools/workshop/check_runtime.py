"""Run against a disposable Git repository containing fixtures/workshop."""
import pathlib, subprocess, sys
from runtime import checkout, execute, git
repo=sys.argv[1]; before=git(repo,'status','--porcelain'); worktrees=git(repo,'worktree','list','--porcelain')
with checkout(repo,'HEAD') as (sha,original):
    files=dict(original)
    files['service.test.ts']+="""
import fs from 'node:fs';
import os from 'node:os';
test('sandbox controls',()=>{
 assert.equal(process.getuid(),65534);
 assert.throws(()=>fs.writeFileSync('/host-write','x'));
 assert.equal(fs.existsSync('/var/run/docker.sock'),false);
 assert.deepEqual(Object.keys(os.networkInterfaces()).filter(x=>x!=='lo'),[]);
 assert.equal(fs.readFileSync('/sys/fs/cgroup/memory.max','utf8').trim(),'268435456');
 assert.equal(process.env.HOME,'/tmp');
});
"""
    assert execute(files,sha)['success']
    files['service.test.ts']+="\ntest('regression',()=>assert.fail());"
    assert not execute(files,sha)['success']
    try: execute(original,sha,timeout=0.01)
    except subprocess.TimeoutExpired: pass
    else: raise AssertionError('expected timeout')
assert git(repo,'status','--porcelain')==before and git(repo,'worktree','list','--porcelain')==worktrees
print('Isolation checks, failure, timeout, original checkout and worktree cleanup passed.')
