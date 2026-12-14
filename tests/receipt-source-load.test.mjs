import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readReceiptPhoto} from '../lib/receipt-source-load.ts';

test('the current photo uses a private download without a batch signing request',async()=>{
 const src=await readReceiptPhoto(new AbortController().signal,async()=>({data:new Blob(['photo'],{type:'image/jpeg'}),error:null}),assert.fail,assert.fail);
 try{assert.match(src,/^blob:/);assert.equal(await (await fetch(src)).text(),'photo');}finally{URL.revokeObjectURL(src);}
});
test('storage error and missing image each fall back exactly once',async()=>{
 for(const file of [{data:null,error:Error('timeout')},{data:new Blob([]),error:null}]){
  let retries=0;
  const src=await readReceiptPhoto(new AbortController().signal,async()=>file,async()=>({data:{signedUrl:'https://example.test/photo'},error:null}),()=>retries++);
  assert.equal(src,'https://example.test/photo');assert.equal(retries,1);
 }
});
test('late results after moving to another receipt never trigger a second request',async()=>{
 const controller=new AbortController();
 const req=readReceiptPhoto(controller.signal,async()=>{controller.abort();return {data:null,error:Error('late')};},assert.fail,assert.fail);
 await assert.rejects(req,/CANCELLED/);
});
test('missing signed URL ends loading and a new attempt can still succeed',async()=>{
 const controller=new AbortController();
 const load=async()=>({data:null,error:null});
 await assert.rejects(readReceiptPhoto(controller.signal,load,load,()=>{}),/SOURCE_UNAVAILABLE/);
 assert.equal(await readReceiptPhoto(controller.signal,load,async()=>({data:{signedUrl:'ok'},error:null}),()=>{}),'ok');
});
