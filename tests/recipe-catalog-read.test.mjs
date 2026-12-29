import test from 'node:test';
import assert from 'node:assert/strict';
import {recipeCatalogRead} from '../lib/recipe-catalog-read.ts';

test('rows share one pending read and one snapshot, isolated per editor',async()=>{
 let calls=0;
 const a=recipeCatalogRead(async()=>[++calls]);
 const b=recipeCatalogRead(async()=>['Gras']);
 await Promise.all([a.load(),a.load(),b.load()]);
 await a.load();
 assert.deepEqual(a.get().rows,[1]);
 assert.deepEqual(b.get().rows,['Gras']);
 await a.load(true);
 assert.deepEqual(a.get().rows,[2]);
});
test('timeout retries once, permission failure never retries, manual retry recovers',async()=>{
 let calls=0;
 const source=recipeCatalogRead(async()=>{
  calls++;
  if(calls<3)throw {code:'57014'};
  if(calls===3)throw {code:'42501'};
  return [190];
 },60000,1);
 await source.load();
 assert.equal(calls,2);
 assert.equal(source.get().error,true);
 await source.load(true);
 assert.equal(calls,3);
 assert.equal(source.get().rows,undefined);
 await source.load(true);
 assert.deepEqual(source.get(),{rows:[190]});
});
test('expired entries reload and an older request cannot overwrite a catalog edit',async()=>{
 let calls=0,finish;
 const source=recipeCatalogRead(async()=>++calls===1?[100]:new Promise(resolve=>{finish=resolve;}),0);
 await source.load();
 const stale=source.load();
 source.replace([110]);
 finish([105]);
 await stale;
 assert.deepEqual(source.get().rows,[110]);
});
test('closing an editor cancels the read without retry or publishing stale rows',async()=>{
 let calls=0;
 const source=recipeCatalogRead(async signal=>{calls++;await Promise.resolve();signal.throwIfAborted();return [99];});
 const pending=source.load();
 source.stop();
 await pending;
 assert.equal(calls,1);
 assert.deepEqual(source.get(),{});
});
