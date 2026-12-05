import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {parseWorld} from '../../src/contract/world';
import {navigationIndex} from '../../src/world/navigation';
it('indexes the offline source sample in both directions and resolves every cited line',()=>{
  const {world:raw,sources}=JSON.parse(readFileSync('public/cartographer/sample.json','utf8'));
  const world=parseWorld(raw);
  const idx=navigationIndex(world);
  for(const link of world.relationships) {
    expect(idx.incoming.get(link.to)).toContain(link);
    expect(idx.outgoing.get(link.from)).toContain(link);
    const {path,lines}=link.evidence.source;
    if(lines) expect(sources[path].split('\n').length).toBeGreaterThanOrEqual(lines[1]);
  }
});
