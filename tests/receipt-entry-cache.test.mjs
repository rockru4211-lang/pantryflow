import test from 'node:test';
import assert from 'node:assert/strict';
import {ReceiptEntryCache} from '../lib/receipt-entry-cache.ts';

test('94 receipts reuse one directory and share a pending price read without sharing workspaces',async()=>{
 const session=new ReceiptEntryCache(), other=new ReceiptEntryCache();
 let calls=0;
 const read=async()=>{calls++;return ['one'];};
 await Promise.all(Array.from({length:94},()=>session.read('prices',read)));
 for(let i=0;i<94;i++)await session.read('suppliers',read);
 assert.equal(calls,2);
 assert.equal(other.peek('suppliers'),undefined);
 await other.read('prices',read);
 assert.equal(calls,3);
});
test('stale prices survive timeouts, cool down, and support a single explicit retry',async()=>{
 const session=new ReceiptEntryCache();
 session.put('prices',40);
 const time=session.peek('prices').time;
 session.stale('prices');
 const fail=async()=>{throw Error('timeout')};
 await assert.rejects(session.read('prices',fail));
 assert.deepEqual(session.peek('prices'),{value:40,time,fresh:false});
 await assert.rejects(session.read('prices',async()=>41),/TIMEOUT/);
 assert.equal(await session.read('prices',async()=>42,60000,true),42);
 assert.equal(session.peek('prices').value,42);
});
test('denied reads discard cached values and a late response cannot replace a write',async()=>{
 const session=new ReceiptEntryCache();
 session.put('suppliers',['s'],0);
 await assert.rejects(session.read('suppliers',async()=>{throw {code:'42501'}}));
 assert.equal(session.peek('suppliers'),undefined);
 const old=session.read('prices',async()=>5);
 session.put('prices',6);
 await old;
 assert.equal(session.peek('prices').value,6);
 session.invalidate('prices');
 assert.equal(session.peek('prices'),undefined);
});

test('ingredient matching can join a price read and fall back to codes without another query',async()=>{
 const session=new ReceiptEntryCache();
 const price=session.read('prices',async()=>['CP-0001']);
 assert.deepEqual(await session.existing('prices'),await price);
 session.invalidate('prices');
 session.put('codes',['CP-0002']);
 const failed=session.read('prices',async()=>{throw Error('timeout')});
 assert.deepEqual(await session.existing('prices')??await session.existing('codes'),['CP-0002']);
 await assert.rejects(failed);
});
