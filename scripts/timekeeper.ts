import {timeReport} from './review/timekeeper';
const [dir,base,head,out]=process.argv.slice(2);
if(!dir||!base||!head||!out)throw new Error('Usage: timekeeper <repository> <base-ref> <head-ref> <output.html>');
await timeReport(dir,base,head,out);
