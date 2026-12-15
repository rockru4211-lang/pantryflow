import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {receiptPriceChangePrompt} from '../lib/receipt-review.ts';
import {receiptReadRows} from '../lib/receipt-read.ts';
const source=readFileSync(new URL('../lib/receipt-accounting-api.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source.slice(source.indexOf('async function confirmReceiptPrices'),source.indexOf('export async function beginReceiptManualReview')),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const line={product_name:'測試品',unit:'包',unit_price:21.5};
const payload={lines:[line,{...line,handling:'FREIGHT'}],header:{},review_completed:true,removed_row_keys:[]};
const success={data:{saved:true,account:{lines:payload.lines}}};
function harness(responses,approve=true){
 const calls=[],prompts=[],limits=[];
 const ctx={exports:{},Event,receiptPriceChangePrompt,receiptReadRows,
  client:{rpc:(action,args)=>({abortSignal:()=>{calls.push({action,args});return responses.shift();}})},
  operationDeadline:async(run,ms)=>{limits.push(ms);return run(new AbortController().signal);},
  window:{confirm:msg=>{prompts.push(msg);return approve;},dispatchEvent(){}}};
 runInNewContext(code,ctx);
 return {calls,prompts,limits,save:(data=payload)=>ctx.exports.saveReceiptReview('shop','batch',data,'one-request')};
}
test('advisory timeout still writes the exact edited unit price and keeps freight',async()=>{
 const h=harness([{error:{code:'57014'}},success]);
 const result=await h.save();
 assert.ok(h.limits[0]>5000);assert.equal(h.prompts.length,0);
 assert.equal(h.calls[0].args.p_data.lines.length,1);
 assert.equal(h.calls[1].args.p_data,payload);assert.equal(result.lines[0].unit_price,21.5);
});
test('real changes still need confirmation and a cancellation never writes',async()=>{
 const comparison={data:[{name:line.product_name,unit:line.unit,before:20,after:21.5}]};
 const h=harness([comparison],false);
 await assert.rejects(h.save(),/RECEIPT_PRICE_CHANGE_CANCELLED/);
 assert.match(h.prompts[0],/20 → 21.5/);assert.equal(h.calls.length,1);
 const ok=harness([comparison,success]);await ok.save();assert.equal(ok.calls.length,2);
});
test('retry the cancelled statement once with the same key, never repeat conflicts or claim missing saves',async()=>{
 const h=harness([{data:[]},{error:{code:'57014'}},success]);await h.save();
 assert.equal(h.calls.length,3);assert.equal(h.calls[1].args,h.calls[2].args);
 const conflict=harness([{data:[]},{error:{code:'40001'}}]);
 await assert.rejects(conflict.save(),{code:'40001'});assert.equal(conflict.calls.length,2);
 await assert.rejects(harness([{data:[]},{data:{saved:true}}]).save(),/SAVE_NOT_CONFIRMED/);
 const denied=harness([{error:{code:'42501'}}]);await assert.rejects(denied.save(),{code:'42501'});assert.equal(denied.calls.length,1);
});
test('freight and custody alone skip historical pricing',async()=>{
 const h=harness([success]);await h.save({...payload,lines:[payload.lines[1],{...line,handling:'CUSTODY_RELEASE'}]});
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'save_baihuayuan_receipt_entry');
});
