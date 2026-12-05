import {intelligence} from './review/intelligence';
const [dir,base,head,out,lcov,boundaries]=process.argv.slice(2);
if(!dir||!base||!head||!out)throw new Error('Usage: citadel <repo> <base> <head> <report.html> [coverage.info] [allowed top-level pairs, e.g. src>lib]');
await intelligence(dir,base,head,out,lcov,boundaries);
