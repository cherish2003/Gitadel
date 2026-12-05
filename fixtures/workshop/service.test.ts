import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shipping} from './service.ts';
test('above threshold',()=>assert.equal(shipping(60),0));
