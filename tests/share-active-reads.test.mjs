import test from 'node:test';
import assert from 'node:assert/strict';
import {shareActiveReads} from '../lib/share-active-reads.ts';
function fixture(){
 const pending=[];
 const fetcher=shareActiveReads((url,init)=>new Promise(resolve=>pending.push({resolve,init})),'https://test.invalid');
 const run=(user='a',store='a',op='inventory_month_read',signal)=>fetcher('https://test.invalid/rest/v1/rpc/'+op,{method:'POST',body:JSON.stringify({store}),headers:{Authorization:user},signal});
 const finish=()=>pending.forEach(({resolve},i)=>resolve(new Response(String(i))));
 return {run,finish,pending};
}
test('in-flight reads share only within the same account, operation and store',async()=>{
 const {run,finish,pending}=fixture();
 const tasks=[run(),run(),run('b'),run('a','b'),run('a','a','get_app_context')];
 assert.equal(pending.length,4);finish();
 assert.deepEqual(await Promise.all(tasks.map(async p=>(await p).text())),['0','0','1','2','3']);
 const next=run();assert.equal(pending.length,5);finish();await next;
});
test('one cancelled editor does not abort another reader',async()=>{
 const {run,finish,pending}=fixture();
 const controller=new AbortController();
 const first=run('a','a','inventory_month_read',controller.signal),second=run();
 controller.abort();await assert.rejects(first,{name:'AbortError'});
 assert.equal(pending[0].init.signal.aborted,false);finish();assert.equal(await (await second).text(),'0');
});
test('saves are never merged and invalidate earlier reads',async()=>{
 const {run,finish,pending}=fixture();
 const requests=[run(),run('a','a','save_pilot_count_drafts'),run('a','a','save_pilot_count_drafts'),run()];
 assert.equal(pending.length,4);finish();await Promise.all(requests);
});
