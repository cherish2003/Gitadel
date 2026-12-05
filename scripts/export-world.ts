import { parseWorld } from '../src/contract/world';
import { analyzeRevision } from './analyze-revision';
const { world } = await analyzeRevision(process.argv[2] ?? '.', process.argv[3] ?? 'HEAD');
process.stdout.write(JSON.stringify(parseWorld(world)) + '\n');
