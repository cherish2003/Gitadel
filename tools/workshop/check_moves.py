"""Verify the move lifecycle in a disposable clean shipping fixture repository."""
import tempfile,pathlib,sys
from commander import move,rollback
from runtime import git
import json
p=pathlib.Path(sys.argv[1]);d=pathlib.Path(tempfile.mkdtemp())
for kind in ('scout','fortify','repair'):
 receipt=d/kind;move(p,kind,receipt,input_fn=lambda _:'APPLY')
 assert json.loads(receipt.read_text())['history'][-1]['state']=='Applied'
 if kind!='scout':rollback(p,receipt,input_fn=lambda _:'ROLLBACK')
 assert not git(p,'status','--porcelain').strip()
move(p,'repair',d/'reject',input_fn=lambda _:'REJECT');assert not git(p,'status','--porcelain').strip()
print('All move lifecycle checks passed.')
