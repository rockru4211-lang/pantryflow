import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import React from 'react';
import ts from 'typescript';
import {coalescedRead} from '../lib/coalesced-read.ts';
import {operationDeadline} from '../lib/operation-deadline.ts';
const source=readFileSync(new URL('../app/pilot/ingredient-prices-workspace.tsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function','function');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const flush=async()=>{for(let i=0;i<60;i++)await Promise.resolve();};
const find=(n,p)=>!n?[]:Array.isArray(n)?n.flatMap(x=>find(x,p)):typeof n!=='object'?[]:[...(p(n)?[n]:[]),...find(n.props?.children,p)];
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):String(n??'');
const sampleCatalog=id=>({ingredients:[{id}],can_price:true,suppliers:[],supply_states:[],supply_events:[]});
async function mountWorkspace(readResponses,shared=false){
 const hooks=[],effects=[],calls=[],readSignals=[];let i=0,readCount=0;
 const useMemo=(fn,deps)=>{const k=i++,old=hooks[k];if(!old||deps.some((d,j)=>d!==old.deps[j]))hooks[k]={value:fn(),deps};return hooks[k].value;};
 const scope={React,PurchaseBaselineTable:'Baseline',canData:()=>false,coalescedRead,operationDeadline,emptyPriceSheet:{ingredients:[]},IngredientPriceSheet:'Sheet',SupplyRecords:'Supply',PriceChanges:'Changes',RecipeRowMenu:()=>null,CodeManagement:'Codes',ArrowLeft:'Arrow',canExportData:()=>true,appError:e=>String(e),document:{visibilityState:'visible'},window:{setTimeout:fn=>{fn();return 1;},clearTimeout(){},addEventListener(){},removeEventListener(){}},setInterval:()=>1,clearInterval(){},
 useState:v=>{const k=i++;if(!(k in hooks))hooks[k]=v;return [hooks[k],v=>{hooks[k]=v;}];},useRef:v=>{const k=i++;return hooks[k]||(hooks[k]={current:v});},useMemo,useCallback:(fn,deps)=>useMemo(()=>fn,deps),useEffect:fn=>{i++;effects.push(fn);},
 supabase:{auth:{getUser:async()=>({data:{user:{id:'u'}}})},rpc:(_name,args)=>{if(_name==='get_purchase_catalog_baseline'){calls.push('baseline');return {abortSignal:()=>Promise.resolve(readResponses[readCount++])};}calls.push(args.p_action);const p=Promise.resolve(args.p_action==='read'?readResponses[readCount++]:{data:{ok:true}});p.abortSignal=signal=>{if(args.p_action==='read')readSignals.push(signal);return p;};return p;}}};
 runInNewContext(code,scope);
 const render=()=>{i=0;return scope.IngredientSession({store:{id:'s',role:'OWNER',name:shared?'Gras':'店',business_type:'SINGLE_RESTAURANT'},onBack(){}});};
 render();const cleanup=effects[0]();if(shared)effects[2]();await flush();
 return {render,calls,readSignals,cleanup};
}
test('a committed save remains successful when refresh fails, and the previous catalog stays visible',async()=>{
 const catalog=sampleCatalog('saved');
 const {render,calls,cleanup}=await mountWorkspace([{data:catalog},{error:Error('refresh failed')}]);
 const sheet=find(render(),n=>n.type==='Sheet')[0];assert.equal(sheet.props.data,catalog);
 await sheet.props.save('save',{id:'saved'},'request');await flush();
 const tree=render();assert(text(tree).includes('修改已儲存'));assert.equal(find(tree,n=>n.type==='Sheet')[0].props.data,catalog);assert.equal(calls.filter(x=>x==='save').length,1);cleanup();
});
test('a statement timeout ends loading without repeating the expensive database read',async()=>{
 const catalog=sampleCatalog('ingredient');
 const {render,calls,readSignals,cleanup}=await mountWorkspace([{error:{code:'57014'}},{data:catalog}]);
 const tree=render();
 assert.deepEqual(calls,['read']);
 assert.equal(readSignals.length,1);
 assert.equal(find(tree,n=>n.type==='Sheet')[0].props.loaded,false);
 assert.equal(find(tree,n=>n.type==='Sheet')[0].props.syncing,false);
 assert.match(text(tree),/食材資料讀取逾時。/);
 cleanup();
});
test('a network failure retries once and exposes a useful failure reason if the gateway still times out',async()=>{
 const {render,calls,cleanup}=await mountWorkspace([{status:0,error:{message:'network internals'}},{status:504,error:{message:'gateway internals'}}]);
 const tree=render();
 assert.deepEqual(calls,['read','read']);
 assert.match(text(tree),/食材資料讀取逾時。/);
 assert.doesNotMatch(text(tree),/internals/);
 assert.equal(find(tree,n=>n.type==='Sheet')[0].props.loaded,false);
 cleanup();
});
test('permission and malformed response errors never retry or mark the price sheet as loaded',async()=>{
 for(const [response,message] of [[{status:403,error:{code:'42501'}},'目前登入身分無法讀取此門市的食材資料。'],[{data:{ingredients:[]}},'食材資料讀取失敗。']]){
  const {render,calls,cleanup}=await mountWorkspace([response]);
  const tree=render();
  assert.deepEqual(calls,['read']);
  assert.match(text(tree),new RegExp(message));
  assert.equal(find(tree,n=>n.type==='Sheet')[0].props.loaded,false);
  cleanup();
 }
});

test('shared prices recover once from timeout and reuse the loaded rows on tab changes',async()=>{
 const {render,calls,cleanup}=await mountWorkspace([{error:{code:'57014'}},{data:[{item_code:'CP-0001'}]}],true);
 assert.deepEqual(calls,['baseline','baseline']);
 assert.equal(find(render(),n=>n.type==='Baseline')[0].props.rows[0].item_code,'CP-0001');
 find(render(),n=>n.type==='button'&&text(n)==='歷史紀錄')[0].props.onClick();
 await flush();assert.deepEqual(calls,['baseline','baseline']);cleanup();
});
test('shared price access failures do not retry and never show a false empty list',async()=>{
 const {render,calls,cleanup}=await mountWorkspace([{error:{code:'42501'}}],true);
 assert.deepEqual(calls,['baseline']);assert.match(text(render()),/無法讀取此門市/);
 assert.equal(find(render(),n=>n.type==='Baseline').length,0);cleanup();
});
