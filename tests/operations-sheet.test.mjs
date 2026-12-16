import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
import React from 'react';
import ts from 'typescript';
import {inventoryValuationDraft} from '../lib/inventory-valuation.ts';
import {clearChangedAutomaticUnit} from '../lib/cost-price.ts';
import * as specification from '../lib/purchase-specification.ts';
import {receiptCategoryOptions} from '../lib/receipt-categories.ts';
import {receiptHandling,receiptHandlingLabels} from '../lib/receipt-review.ts';
import * as helpers from '../lib/operations-sheet.ts';
import * as stockDisplay from '../lib/backoffice-stock-display.ts';
import * as draftHelpers from '../lib/operations-sheet-draft.ts';
const require=createRequire(import.meta.url);
const source=readFileSync(new URL('../app/pilot/operations-sheet.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source.slice(source.indexOf('export default function')).replace('export default ',''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const columns=[{key:'name',label:'品名',required:true},{key:'quantity',label:'數量',type:'number'},{key:'price',label:'單價',type:'number'},{key:'amount',label:'金額',readonly:true}];
const row=(id,quantity='2')=>({id,state:'LIVE',values:{name:id,quantity,price:'5',amount:String(Number(quantity)*5)}});
const receiptLine=(id,values={},ingredientId)=>({
 ...row(id),meta:{batch:id,ingredientId},values:{date:'2026-11-15',name:'大蒜仁',supplier:'雄泉鮮食',
  unit:'台斤',specification:'',quantity:'0.38',price:'112',amount:'42.56',...values},
});
const nodes=n=>Array.isArray(n)?n.flatMap(nodes):!n||typeof n!=='object'?[]:[n,...nodes(n.props?.children)];
const text=n=>typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(text).join(''):n?.props?text(n.props.children):'';
const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
function harness(options={}){const hooks=[],calls=[],exports=[],confirms=[],microtasks=[],intervals=new Map(),listeners=new Map();const storage=options.storage||new Map();const draftStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>{if(options.storageFails)throw Error('QUOTA');storage.set(key,value);},removeItem:key=>storage.delete(key)};let cursor=0,effects=[],changed=false,tree,id=0,failed='',refreshes=0,refreshFails=false,confirmAnswer=true;const persisted=options.rows?[...options.rows]:[row('a'),row('b')];
 const props={autoRefresh:options.autoRefresh,cloudDraft:options.cloudDraft,userId:options.userId||'u1',title:'測試',scope:options.scope||'test',rows:[...persisted],columns:options.columns||columns,defaults:{name:'',quantity:'',price:''},month:options.month||'2026-10',loading:false,error:'',onMonth(){},onSave:async r=>{calls.push(r);if(r.id===failed)throw Error('NETWORK');const index=persisted.findIndex(p=>p.id===r.id);if(index>=0)persisted[index]={...r,fresh:false};else persisted.push({...r,fresh:false});},onRefresh:async()=>{refreshes++;if(refreshFails){props.error='讀取失敗';throw Error('REFRESH_FAILED');}props.error='';props.rows=[...persisted];},onRemove:async()=>{},registerLeave(fn){props.leave=fn;}};
 const scope={WorkDateRangePicker:"WorkDateRangePicker",WorkDayPicker:"WorkDayPicker",WorkMonthPicker:"WorkMonthPicker",inventoryValuationDraft,clearChangedAutomaticUnit,React,receiptCategoryOptions,receiptHandling,receiptHandlingLabels,Fragment:React.Fragment,WorkspaceEditDialog:'WorkspaceEditDialog',require,queueMicrotask:fn=>microtasks.push(fn),...helpers,...specification,...draftHelpers,...stockDisplay,workspaceStorage:()=>draftStorage,crypto:{randomUUID:()=>`new-${++id}`},document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}},window:{setInterval:fn=>{const id=Symbol();intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id),confirm:message=>{confirms.push(message);return confirmAnswer;},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)},exportRows:async(...args)=>exports.push(args),useState:initial=>{const i=cursor++;if(!hooks[i])hooks[i]={value:initial,set(v){const next=typeof v==='function'?v(hooks[i].value):v;if(!Object.is(next,hooks[i].value)){hooks[i].value=next;changed=true;}}};return [hooks[i].value,hooks[i].set];},useRef:v=>{const i=cursor++;return hooks[i]||(hooks[i]={current:v});},useCallback:(fn,deps)=>{const i=cursor++;if(!same(hooks[i]?.deps,deps))hooks[i]={fn,deps};return hooks[i].fn;},useEffect:(fn,deps)=>{const i=cursor++;if(!same(hooks[i]?.deps,deps))effects.push(()=>{hooks[i]?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}};
 runInNewContext(compiled,scope);
 function render(){let count=0;do{changed=false;cursor=0;effects=[];tree=scope.OperationsSheet(props);effects.forEach(fn=>fn());while(microtasks.length)microtasks.shift()();if(++count>30)throw Error('render loop');}while(changed);return tree;}
 const field=label=>nodes(render()).find(n=>n.props?.['aria-label']===label);
 const button=label=>nodes(render()).find(n=>n.type==='button'&&text(n)===label);
 render();return {tick:()=>{for(const fn of intervals.values())fn();},focus:()=>listeners.get('focus')?.(),props,calls,exports,storage,confirms,field,button,render,failRefresh:value=>refreshFails=value,confirm:value=>confirmAnswer=value,refreshes:()=>refreshes,fail:id=>failed=id,text:()=>text(render()),click(label){const b=button(label);assert.ok(b,`button ${label}`);if(!b.props.disabled)b.props.onClick();render();},edit(label,value){field(label).props.onChange({target:{value}});render();},async settle(){for(let i=0;i<35;i++){await Promise.resolve();render();}},import(files){nodes(render()).find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files}});render();}};
}
test('partial save preserves unsaved input and retries only remaining rows with the same request',async()=>{const h=harness();h.click('編輯全部');h.edit('a 數量','3');h.edit('b 數量','4');assert.equal(h.calls.length,0);h.fail('b');h.click('儲存變更');await h.settle();assert.deepEqual(h.calls.map(r=>r.id),['a','b']);assert.equal(h.props.rows[0].values.quantity,'3');assert.equal(h.field('b 數量').props.value,'4');const request=h.calls[1].requestId;h.fail('');h.click('儲存變更');await h.settle();assert.deepEqual(h.calls.map(r=>r.id),['a','b','b']);assert.equal(h.calls[2].requestId,request);assert.match(h.text(),/已儲存 1 筆/);});
test('new row stays inline and does not persist until save; cancel leaves database alone',()=>{const h=harness();h.click('新增');assert.ok(h.field('新增 品名'));assert.equal(nodes(h.render()).filter(n=>n.type==='table').length,1);assert.equal(h.calls.length,0);h.click('取消編輯');assert.equal(h.calls.length,0);assert.equal(h.field('新增 品名'),undefined);});
test('read-only or load failure blocks stale edits and writes',async()=>{const h=harness();h.click('編輯全部');h.edit('a 數量','3');h.props.readOnly=true;h.click('儲存變更');await h.settle();assert.equal(h.calls.length,0);assert.equal(h.field('a 數量'),undefined);});
test('IME composition blocks save until committed',async()=>{const h=harness();h.click('編輯全部');h.edit('a 數量','3');h.field('a 數量').props.onCompositionStart();h.click('儲存變更');await h.settle();assert.equal(h.calls.length,0);h.field('a 數量').props.onCompositionEnd();h.click('儲存變更');await h.settle();assert.equal(h.calls.length,1);});
test('multi-file import previews within the table, deduplicates and requires explicit save',async()=>{const h=harness();const XLSX=require('xlsx');const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([{'品名':'新食材','數量':'3','單價':'20'}]),'資料');const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});const file={name:'import.xlsx',arrayBuffer:async()=>bytes};h.import([file,file]);await h.settle();assert.equal(h.calls.length,0);assert.match(h.text(),/匯入預覽 1 筆，略過 1 筆/);assert.equal(h.field('新食材 數量').props.value,'3');h.click('儲存變更');await h.settle();assert.equal(h.calls.length,1);});
test('import normalizes numbers/dates, ignores protected columns and rejects removed identities',()=>{let id=0;const cols=[...columns,{key:'date',label:'日期',type:'date'},{key:'unit',label:'單位',editable:r=>r.fresh}];const original={...row('a'),values:{...row('a').values,date:'2026-10-01',unit:'包'}};const r=helpers.sheetImports([{'資料編號':'a','品名':'a','數量':'1,000','日期':'2026/10/2','單位':'瓶','金額':'999'}],cols,[original],{},()=>String(++id));assert.equal(r.rows[0].values.quantity,'1000');assert.equal(r.rows[0].values.date,'2026-10-02');assert.equal(r.rows[0].values.unit,'包');assert.equal(r.rows[0].values.amount,'5000');assert.throws(()=>helpers.sheetImports([{'資料編號':'a'}],cols,[{...original,state:'REMOVED'}],{},()=>''),/已移除/);assert.throws(()=>helpers.sheetImports([{'資料編號':'foreign-store'}],cols,[original],{},()=>''),/資料編號/);});
test('receipt merge retains another row’s header update and rejects same-field conflicts',()=>{const base={supplier:'舊供應商',name:'a',quantity:'2'};assert.deepEqual(helpers.sheetMerge(base,{...base,quantity:'3'},{...base,supplier:'新供應商'},Object.keys(base)),{supplier:'新供應商',name:'a',quantity:'3'});assert.throws(()=>helpers.sheetMerge(base,{...base,quantity:'3'},{...base,quantity:'4'},Object.keys(base)),/REVISION_CONFLICT/);});
test('export chooses selected persisted rows and retains roundtrip identity',async()=>{const h=harness();h.field('選取 a').props.onChange({target:{checked:true}});h.click('匯出');await h.settle();assert.equal(h.exports[0][0].length,1);assert.equal(h.exports[0][0][0]['資料編號'],'a');});
test('failed refresh after partial save has a non-destructive retry path',async()=>{
 const h=harness();h.click('編輯全部');h.edit('a 數量','3');h.edit('b 數量','4');h.fail('b');h.failRefresh(true);h.click('儲存變更');await h.settle();
 assert.equal(h.props.error,'讀取失敗');assert.equal(h.field('b 數量').props.value,'4');assert.equal(h.button('保留輸入並重試讀取').props.disabled,false);assert.equal(h.button('儲存變更').props.disabled,true);
 const request=h.calls[1].requestId;h.failRefresh(false);h.click('保留輸入並重試讀取');await h.settle();assert.equal(h.props.rows[0].values.quantity,'3');assert.equal(h.field('b 數量').props.value,'4');h.fail('');h.click('儲存變更');await h.settle();assert.deepEqual(h.calls.map(r=>r.id),['a','b','b']);assert.equal(h.calls[2].requestId,request);assert.equal(h.storage.size,0);
});
test('draft survives remount with its retry token and is only committed after explicit restore and save',async()=>{
 const h=harness();h.click('編輯全部');h.edit('a 數量','7');assert.equal(h.calls.length,0);const key=draftHelpers.sheetDraftKey('u1','test','2026-10');const saved=JSON.parse(h.storage.get(key));assert.equal(saved.rows.length,1);assert.equal(saved.rows[0].values.quantity,'7');
 const restored=harness({storage:h.storage});assert.ok(restored.button('恢復草稿'));assert.equal(restored.button('新增').props.disabled,true);assert.equal(restored.calls.length,0);restored.click('恢復草稿');assert.equal(restored.field('a 數量').props.value,'7');assert.equal(restored.calls.length,0);restored.click('儲存變更');await restored.settle();assert.equal(restored.calls[0].requestId,saved.rows[0].requestId);assert.equal(restored.storage.size,0);
});
test('drafts are isolated by account, store/module scope and month',()=>{
 const h=harness();h.click('編輯全部');h.edit('a 數量','7');const before=[...h.storage];for(const options of [{userId:'u2'},{scope:'other-store'},{scope:'waste'},{month:'2026-09'}]){const other=harness({...options,storage:h.storage});assert.equal(other.button('恢復草稿'),undefined);}assert.deepEqual([...h.storage],before);
});
test('discarding a recovered draft requires confirmation and never writes to the server',()=>{
 const h=harness();h.click('新增');h.edit('新增 品名','新食材');const restored=harness({storage:h.storage});restored.confirm(false);restored.click('捨棄草稿');assert.ok(restored.button('恢復草稿'));restored.confirm(true);restored.click('捨棄草稿');assert.equal(restored.button('恢復草稿'),undefined);assert.equal(restored.calls.length,0);assert.equal(h.storage.size,0);
});
test('storage failure is visible and never discards the in-memory input',()=>{
 const h=harness({storageFails:true});h.click('編輯全部');h.edit('a 數量','9');assert.equal(h.field('a 數量').props.value,'9');assert.match(h.text(),/無法暫存草稿/);assert.doesNotMatch(h.text(),/草稿已暫存/);assert.equal(h.storage.size,0);
});
test('a stale second tab does not replace an already newer local draft',()=>{
 const storage=new Map();const first=harness({storage}),second=harness({storage});first.click('編輯全部');second.click('編輯全部');first.edit('a 數量','6');const snapshot=[...storage];second.edit('a 數量','8');assert.deepEqual([...storage],snapshot);assert.equal(second.field('a 數量').props.value,'8');assert.match(second.text(),/另一個分頁已更新草稿/);
});
test('export warns about drafts and uses only persisted values, excluding newly added rows',async()=>{
 const h=harness();h.click('編輯全部');h.edit('a 數量','9');h.click('新增');h.edit('新增 品名','新食材');h.confirm(false);h.click('匯出');await h.settle();assert.equal(h.exports.length,0);h.confirm(true);h.click('匯出');await h.settle();const exported=h.exports[0][0];assert.equal(exported.length,2);assert.equal(exported.find(r=>r['資料編號']==='a')['數量'],'2');assert.equal(exported.find(r=>r['資料編號']==='a')['金額'],'10');assert.ok(h.confirms.some(m=>m.includes('只匯出已儲存版本')));assert.equal(h.calls.length,0);
});
test('selecting only fresh rows cannot silently export an empty or unrelated workbook',async()=>{
 const h=harness();h.click('新增');h.edit('新增 品名','新食材');h.field('選取 新食材').props.onChange({target:{checked:true}});h.click('匯出');await h.settle();assert.equal(h.exports.length,0);assert.match(h.text(),/新增列請先儲存/);
});
test('refresh that removes an edited row keeps its draft visible without writing it back',async()=>{
 const h=harness();h.click('編輯全部');h.edit('b 數量','8');h.props.rows=[row('a')];assert.match(h.text(),/b/);assert.equal(h.field('b 數量'),undefined);h.click('儲存變更');await h.settle();assert.equal(h.calls.length,0);assert.match(h.text(),/不在此月份，草稿保留/);const snapshot=JSON.parse([...h.storage.values()][0]);assert.equal(snapshot.rows[0].values.quantity,'8');
});
test('export is unavailable while the server snapshot is unconfirmed after a load error',async()=>{
 const h=harness();h.props.error='讀取失敗';h.click('匯出');await h.settle();assert.equal(h.exports.length,0);assert.equal(h.button('重新讀取').props.disabled,false);
});


test('cloud draft is explicit, independent of formal save, and remains on a conflict',async()=>{
 let token=null;const writes=[];
 const cloudDraft={read:async()=>null,save:async(rows,expected,next)=>{if(expected!==token)throw Error('DRAFT_CHANGED');token=next;writes.push(rows);return {version:1,token:next,updatedAt:'2026-10-08',rows};}};
 const h=harness({cloudDraft});await h.settle();h.click('編輯全部');h.edit('a 數量','9');h.click('保存草稿');await h.settle();assert.equal(writes.length,1);assert.equal(writes[0][0].values.quantity,'9');assert.equal(h.calls.length,0);assert.match(h.text(),/草稿已保存至系統/);
 token='another-device';h.edit('a 數量','10');h.click('保存草稿');await h.settle();assert.equal(h.field('a 數量').props.value,'10');assert.match(h.text(),/其他裝置已修改草稿/);assert.equal(h.calls.length,0);
});
test('remote draft is recovered with its original request identity on another device',async()=>{
 const draft={...row('a','8'),requestId:'saved-request'};
 const h=harness({cloudDraft:{read:async()=>({version:1,token:'remote',updatedAt:'2026-10-08',rows:[draft]}),save:async(rows,expected,token)=>({version:1,token,updatedAt:'2026-10-08',rows})}});
 await h.settle();assert.ok(h.button('恢復草稿'));h.click('恢復草稿');assert.equal(h.field('a 數量').props.value,'8');h.click('儲存變更');await h.settle();assert.equal(h.calls[0].requestId,'saved-request');
});
test('inventory zone filter includes multi-zone rows and exports the same persisted scope',async()=>{
 const h=harness({scope:'inventory-store'});h.props.rows=[{...row('a'),values:{...row('a').values,zone:'冷藏庫、乾貨區'}},{...row('b'),values:{...row('b').values,zone:'冷凍庫'}}];
 h.edit('篩選儲物區','乾貨區');assert.ok(h.field('選取 a'));assert.equal(h.field('選取 b'),undefined);
 h.click('匯出');await h.settle();assert.deepEqual(Array.from(h.exports[0][0],r=>r['資料編號']),['a']);
});
test('integrated inventory keeps the opening column optional, searchable codes and source details',async()=>{
 const inventoryColumns=[
  {key:'code',label:'編碼',readonly:true},
  {key:'name',label:'品名'},
  {key:'supplier',label:'供應商',readonly:true},
  {key:'zone',label:'儲物區'},
  {key:'opening',label:'期初庫存',readonly:true,display:r=>r.values.opening||'—'},
  {key:'quantity',label:'期末庫存',type:'number'},
  {key:'purchase_price',label:'進價',type:'number'},
  {key:'amount',label:'庫存金額',readonly:true},
  {key:'note',label:'備註'},
 ];
 const first={...row('a'),values:{...row('a').values,code:'ING-001',supplier:'鮮牧',zone:'冷凍',opening:'0',purchase_price:'5',price_source:'貨單 10/01',price_batch_id:'batch-1'}};
 const second={...row('b'),values:{...row('b').values,code:'ING-002',opening:''}};
 const h=harness({scope:'inventory-store',rows:[first,second],columns:inventoryColumns});
 const sources=[];
 Object.assign(h.props,{inventoryLayout:true,onInventoryPriceSource:id=>sources.push(id)});
 h.props.inventoryOpening={visible:false,onChange:visible=>{h.props.inventoryOpening.visible=visible;}};
 const headers=()=>nodes(h.render()).filter(n=>n.type==='th').map(text);
 const toggle=checked=>nodes(h.render()).find(n=>n.type==='label'&&text(n)==='顯示期初').props.children[0].props.onChange({target:{checked}});
 assert.deepEqual(headers(),['編碼','品名','供應商','期末庫存','進價','庫存金額','備註','操作']);
 assert.equal(h.field('篩選儲物區'),undefined);
 assert.equal(h.field('篩選供應商'),undefined);
 toggle(true);
 assert.deepEqual(headers().slice(0,5),['編碼','品名','供應商','期初庫存','期末庫存']);
 assert.deepEqual(nodes(h.render()).filter(n=>n.type==='td'&&n.props['data-column']==='opening').map(text),['0','—']);
 h.edit('搜尋明細','ing-001');
 assert.ok(h.text().includes('ING-001'));
 assert.ok(!h.text().includes('ING-002'));
 toggle(false);
 h.click('更多 ⌄');
 assert.ok(h.text().includes('冷凍'));
 h.click('貨單 10/01');
 assert.deepEqual(sources,['batch-1']);
 h.click('匯出');
 await h.settle();
 assert.equal(h.exports[0][0][0]['期初庫存'],'0');
 assert.equal(h.exports[0][0][0]['編碼'],'ING-001');
});
test('inventory defaults to supplier order in a flat table and leaves new rows at the top',()=>{
 const withSupplier=(id,name,supplier)=>({...row(id),values:{...row(id).values,name,supplier}});
 const h=harness({scope:'inventory-store',rows:[
  withSupplier('b','B2','廠商 B'),withSupplier('a2','A2','廠商 A'),
  withSupplier('a1','A1','廠商 A'),withSupplier('pending','未填',''),
 ],columns:[...columns,{key:'supplier',label:'供應商',readonly:true}]});
 h.props.inventoryLayout=true;
 const names=()=>nodes(h.render()).filter(n=>n.type==='td'&&n.props['data-column']==='name').map(text);
 const suppliers=()=>nodes(h.render()).filter(n=>n.type==='td'&&n.props['data-column']==='supplier').map(text);
 assert.equal(nodes(h.render()).filter(n=>n.type==='tr').length,5);
 assert.deepEqual(names(),['A1','A2','B2','未填']);
 assert.deepEqual(suppliers(),['廠商 A','廠商 A','廠商 B','供應商待確認']);
 h.edit('搜尋明細','廠商 A');
 assert.deepEqual(names(),['A1','A2']);
 assert.deepEqual(suppliers(),['廠商 A','廠商 A']);
 const saved=h.props.rows;
 const fresh={...withSupplier('new','新品',''),fresh:true};
 assert.equal(helpers.sortInventorySheetRows([...saved,fresh],saved)[0],fresh);
});

test('inventory distinguishes an existing purchase price from a missing unit conversion',()=>{
 const h=harness({scope:'inventory-store',rows:[{...row('a'),values:{...row('a').values,
  amount:'',purchase_price:'',price_source:'盤點單位待確認 · 原進價 NT$ 495／公斤',
 }}],columns:[{key:'name',label:'品名'},{key:'purchase_price',label:'進價'},{key:'amount',label:'庫存金額',readonly:true}]});
 h.props.inventoryLayout=true;
 h.props.reportLabel='已計價小計';
 assert.ok(h.text().includes('NT$ 495／公斤'));
 assert.ok(h.text().includes('待換算'));
 assert.ok(h.text().includes('待核對 1 筆'));
 assert.ok(!h.text().includes('待補價'));
});

test('inventory opens only the applicable valuation action on an editable, unpriced count',()=>{
 const a={...row('needs-price'),values:{...row('needs-price').values,amount:''}};
 const b={...row('needs-rate'),values:{...row('needs-rate').values,amount:'',price_pending:'conversion',original_purchase:'NT$ 240／公斤'}};
 const c={...row('zero','0'),values:{...row('zero','0').values,amount:'0'}};
 const h=harness({scope:'inventory-store',rows:[a,b,c,row('priced')],columns:[
  {key:'name',label:'品名'},{key:'purchase_price',label:'進價'},{key:'amount',label:'庫存金額',readonly:true}
 ]});
 const opened=[];
 h.props.inventoryLayout=true;
 h.props.onInventoryValuation=r=>opened.push(r.id);
 h.click('查價');
 h.click('待換算');
 assert.deepEqual(opened,['needs-price','needs-rate']);
 assert.equal(nodes(h.render()).filter(n=>n.type==='button'&&['查價','待換算'].includes(text(n))).length,2);
 h.props.readOnly=true;
 assert.equal(h.button('查價'),undefined);
 assert.equal(h.button('待換算'),undefined);
});

test('inventory shows the original purchase quote even when the valuation uses a different unit',()=>{
 const h=harness({scope:'inventory-store',rows:[{...row('a'),values:{...row('a').values,
  purchase_price:'123.75',original_purchase:'NT$ 495／公斤',unit:'片',amount:'247.50',
 }}],columns:[{key:'name',label:'品名'},{key:'purchase_price',label:'進價',type:'number'},{key:'amount',label:'庫存金額',readonly:true}]});
 h.props.inventoryLayout=true;
 const price=()=>nodes(h.render()).find(n=>n.type==='td'&&n.props['data-column']==='purchase_price');
 assert.equal(text(price()),'NT$ 495／公斤');
 assert.ok(h.text().includes('247.50'));
 h.click('編輯全部');
 assert.equal(h.field('a 計價單價').props.value,'123.75');
});

test('inventory spreadsheet accepts the previous quantity and review note headers',()=>{
 const existing=row('a');
 const inventoryColumns=[
  {key:'quantity',label:'期末庫存',type:'number',importAliases:['實盤數量']},
  {key:'note',label:'備註',importAliases:['核對備註']},
  {key:'opening',label:'期初庫存',readonly:true},
 ];
 const {rows}=helpers.sheetImports([{'資料編號':'a','實盤數量':'5','核對備註':'已核對','期初庫存':'9'}],inventoryColumns,[existing],{},()=>crypto.randomUUID());
 assert.equal(rows[0].values.quantity,'5');
 assert.equal(rows[0].values.note,'已核對');
 assert.equal(rows[0].values.opening,undefined);
});

test('price-basis-only changes remain savable even when specification is displayed in one column',()=>{
 const values={name:'奶油',price:'250',purchase_price:'250',price_unit:'瓶',content_quantity:'1',content_unit:'公升',purchase_specification:'1公升'};
 assert.notEqual(helpers.sheetFingerprint(values,columns),helpers.sheetFingerprint({...values,content_quantity:'2',purchase_specification:'2公升'},columns));
});

test('inline pricing specification changes recalculate the amount and export a recoverable package basis',async()=>{
 const h=harness({scope:'waste-store'});
 h.props.columns=[{key:'name',label:'品名'},{key:'quantity',label:'數量',type:'number'},{key:'unit',label:'單位'},{key:'purchase_price',label:'進價',type:'number'},{key:'price_unit',label:'計價規格',pricingBasis:true,options:['瓶','公斤']},{key:'amount',label:'金額',readonly:true}];
 h.props.rows=[{id:'a',state:'LIVE',values:{name:'酒',quantity:'150',unit:'ml',price:'.12',amount:'18',purchase_price:'90',price_unit:'瓶',purchase_specification:'750ml',content_quantity:'750',content_unit:'ml'}}];
 h.click('編輯全部');h.edit('酒 包裝規格','1500ml');assert.match(h.text(),/9/);assert.equal(h.calls.length,0);
 h.click('匯出');await h.settle();assert.equal(h.exports[0][0][0]['包裝規格'],'750ml');
 const imported=helpers.sheetImports([{'品名':'新酒','數量':'150','單位':'ml','進價':'90','計價規格':'瓶','包裝規格':'750ml'}],h.props.columns,[],{},()=>crypto.randomUUID());
 assert.equal(imported.rows[0].values.amount,'18');assert.equal(imported.rows[0].values.price_unit,'瓶');
});

 test('compact operations keep detail fields in-row and save single-row edits without losing price or notes',async()=>{
 const h=harness({scope:'transfer-store'});h.props.compactDetails=true;
 h.props.columns=[{key:'name',label:'品名',required:true},{key:'quantity',label:'數量',type:'number'},{key:'unit',label:'單位',select:true,options:['公斤']},{key:'purchase_price',label:'進價',type:'number'},{key:'price_unit',label:'計價規格',pricingBasis:true,options:['公斤']},{key:'amount',label:'金額',readonly:true},{key:'actor',label:'經手人'},{key:'note',label:'備註'}];
 h.props.rows=[{id:'a',state:'LIVE',values:{name:'奶油',quantity:'2',unit:'公斤',purchase_price:'280',price_unit:'公斤',price:'280',amount:'560',actor:'原經手人',note:'保留備註'}}];
 const headers=()=>nodes(h.render()).filter(n=>n.type==='th').map(text);
 assert.deepEqual(headers(),['品名','數量／單位','金額','操作']);assert(!h.text().includes('原經手人'));assert(!h.text().includes('保留備註'));
 h.click('更多 ⌄');assert(h.text().includes('原經手人'));assert(h.text().includes('保留備註'));assert.equal(nodes(h.render()).filter(n=>n.props?.role==='dialog').length,0);
 h.click('編輯');h.edit('奶油 經手人','新經手人');h.click('儲存變更');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].values.actor,'新經手人');assert.equal(h.calls[0].values.note,'保留備註');assert.equal(h.calls[0].values.purchase_price,'280');
 });
 test('compact removal targets only the opened row and keeps restoration available',async()=>{
 const h=harness({scope:'waste-store'});h.props.compactDetails=true;const removed=[];h.props.onRemove=async(rows,restore)=>removed.push({ids:rows.map(r=>r.id),restore});
 h.click('更多 ⌄');h.click('移除此筆');await h.settle();assert.equal(removed.length,1);assert.deepEqual(Array.from(removed[0].ids),['a']);assert.equal(removed[0].restore,false);
 h.props.rows=[{...row('a'),state:'REMOVED'}];h.click('已移除紀錄');h.click('恢復此筆');await h.settle();assert.equal(removed[1].restore,true);
 });
 test('inventory and receipt retain full columns and state controls without compact opt-in',()=>{
 for(const scope of ['inventory-store','receipt-store']){const h=harness({scope});assert.equal(h.button('更多 ⌄'),undefined);assert(h.button('正式資料'));assert(h.button('新增'));assert(nodes(h.render()).some(n=>n.type==='th'&&text(n).startsWith('單價')));}
 });


test('report totals stay inside the table and follow supplier filtering and persisted export',async()=>{
 const h=harness();h.props.reportLabel='未稅合計';h.props.columns=[...columns,{key:'supplier',label:'供應商'}];
 h.props.rows=[{...row('a'),values:{...row('a').values,supplier:'甲'}},{...row('b'),values:{...row('b').values,supplier:'乙',amount:'30'}}];
 const summary=()=>nodes(h.render()).find(n=>n.props.className==='sheet-report-row');
 assert.match(text(summary()),/NT\$ 40/);assert.equal(nodes(h.render()).filter(n=>n.props.className==='sheet-report-row').length,1);
 h.edit('篩選供應商','乙');assert.match(text(summary()),/NT\$ 30/);assert.equal(h.field('選取 a'),undefined);
 h.click('匯出');await h.settle();assert.deepEqual(Array.from(h.exports[0][0],r=>r['資料編號']),['b']);
 h.click('新增');assert.ok(h.field('新增 品名'));
});
test('missing amounts are blank and centralized while actual zero stays zero',()=>{
 const h=harness();h.props.reportLabel='庫存總金額';h.props.rows=[{...row('a'),values:{...row('a').values,price:'',amount:''}},{...row('b'),values:{...row('b').values,price:'0',amount:'0'}}];
 const amounts=nodes(h.render()).filter(n=>n.type==='td'&&n.props['data-column']==='amount');assert.deepEqual(amounts.map(text),['','0']);
 assert.match(h.text(),/庫存總金額：NT\$ 0/);h.click('價格未完整 1 筆 ›');assert.equal(h.field('選取 b'),undefined);
 assert.doesNotMatch(text(nodes(h.render()).find(n=>n.props.className==='sheet-report-row')),/NT\$ 0/);
 h.click('返回全部明細');assert.ok(h.field('選取 b'));
});
test('switching a report filter preserves edits and saving still saves hidden dirty rows',async()=>{
 const h=harness();h.props.reportLabel='未稅合計';h.click('編輯全部');h.edit('a 數量','3');h.edit('搜尋明細','b');assert.equal(h.field('a 數量'),undefined);h.click('儲存變更');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].values.quantity,'3');
});

test('blur releases stale IME state and saves waste edits exactly once',async()=>{
 const h=harness({scope:'waste-store'});h.props.compactDetails=true;h.click('編輯全部');h.edit('a 品名','紐西蘭一級菲力');h.edit('b 數量','2960');
 h.field('紐西蘭一級菲力 品名').props.onCompositionStart();
 h.click('儲存變更');await h.settle();assert.equal(h.calls.length,0);
 assert.match(text(h.field('編輯操作列')),/文字尚在選字/);
 h.field('紐西蘭一級菲力 品名').props.onBlur();const save=h.button('儲存變更').props.onClick;save();save();await h.settle();
 assert.deepEqual(h.calls.map(r=>r.id),['a','b']);assert.equal(h.calls[0].values.name,'紐西蘭一級菲力');assert.equal(h.storage.size,0);
});
test('a transfer edit opens a dialog, preserves the filtered row, and retries only that record',async()=>{
 const a={...row('生蠔','3'),values:{...row('生蠔','3').values,price:'75',purchase_price:'75',amount:'225',date:'2026-11-07',direction:'二店→一店',unit:'顆',price_unit:'顆',actor:'佳欣',note:''}};
 const cols=[{key:'date',label:'日期',type:'date'},{key:'direction',label:'調撥方向',editable:r=>!!r.fresh},...columns.filter(c=>c.key!=='price'),{key:'unit',label:'單位',editable:r=>!!r.fresh},{key:'purchase_price',label:'進價',type:'number'},{key:'price_unit',label:'計價規格',pricingBasis:true,options:['顆','箱']},{key:'actor',label:'經手人'},{key:'note',label:'備註'}];
 const h=harness({scope:'transfer-store',rows:[a,row('奶油')],columns:cols});h.props.compactDetails=true;
 const dialog=()=>nodes(h.render()).find(n=>n.type==='WorkspaceEditDialog');
 const tbody=()=>nodes(h.render()).find(n=>n.type==='tbody');
 h.edit('搜尋明細','生蠔');h.click('編輯');
 assert.equal(dialog().props.title,'編輯調撥');
 assert.equal(nodes(tbody()).filter(n=>n.type==='tr').length,1);
 assert.equal(nodes(tbody()).filter(n=>n.type==='input').length,0);
 assert.equal(h.field('生蠔 調撥方向'),undefined);
 assert.ok(nodes(dialog()).some(n=>n.type==='summary'&&text(n)==='計價規格與經手人'));
 h.edit('生蠔 數量','4');h.edit('生蠔 備註','補記');
 assert.match(text(tbody()),/225/);assert.match(text(dialog()),/300/);
 h.fail('生蠔');h.click('儲存變更');await h.settle();
 assert.match(text(dialog()),/輸入保留/);assert.equal(h.field('生蠔 數量').props.value,'4');
 h.fail('');h.click('儲存變更');await h.settle();
 assert.deepEqual(h.calls.map(r=>r.id),['生蠔','生蠔']);assert.equal(h.calls[0].requestId,h.calls[1].requestId);
 assert.equal(h.calls[1].values.note,'補記');assert.equal(dialog(),undefined);
 assert.equal(h.field('搜尋明細').props.value,'生蠔');assert.match(text(tbody()),/300/);
});

test('waste editing cancels just the dialog draft and batch editing leaves details collapsed',async()=>{
 const h=harness({scope:'waste-store',columns:[...columns,{key:'reason',label:'原因',select:true,options:['過期','破損']},{key:'note',label:'備註'}],rows:[{...row('a'),values:{...row('a').values,reason:'過期',note:''}},row('b')]});h.props.compactDetails=true;
 const dialog=()=>nodes(h.render()).find(n=>n.type==='WorkspaceEditDialog');
 h.click('編輯');assert.equal(dialog().props.title,'編輯廢棄');h.edit('a 原因','破損');
 h.confirm(false);await dialog().props.onClose();assert.equal(h.field('a 原因').props.value,'破損');
 h.confirm(true);h.click('取消');await h.settle();assert.equal(dialog(),undefined);assert.equal(h.calls.length,0);
 h.click('編輯全部');assert.equal(h.field('a 原因').props.value,'過期');assert.equal(h.field('a 備註'),undefined);
 h.click('更多 ⌄');assert.ok(h.field('a 備註'));assert.equal(dialog().props.wide,true);
});
test('save progress and failed row remain visible next to save controls; retry keeps request',async()=>{
 const h=harness();h.click('編輯全部');h.edit('a 數量','3');h.edit('b 數量','4');h.fail('b');h.click('儲存變更');
 assert.match(text(h.field('編輯操作列')),/正在儲存 1／2/);await h.settle();
 assert.match(text(h.field('編輯操作列')),/「 b」.*已完成 1 筆/);
 const request=h.calls[1].requestId;h.fail('');h.click('儲存變更');await h.settle();assert.equal(h.calls[2].requestId,request);
});

test('unresolved automatic price shows its reason without becoming zero or a draft',()=>{
 const h=harness();h.props.rows=[{...row('a'),values:{...row('a').values,price:'',amount:'',price_source:'已有價格，缺少此單位的包裝換算'}}];
 const amount=nodes(h.render()).find(n=>n.type==='td'&&n.props['data-column']==='amount');
 assert.match(text(amount),/缺少此單位的包裝換算/);assert.equal(h.props.rows[0].values.amount,'');assert.equal(h.calls.length,0);
});

test('automatic pricing remains available without a manual price button and preserves saved prices',async()=>{
 const h=harness();h.props.rows[0]={...h.props.rows[0],values:{...h.props.rows[0].values,unit:'包',price:'',amount:''}};
 const requests=[];h.props.onPrice=async rows=>{requests.push(rows.map(r=>r.id));return rows.map(r=>({...r,values:{...r.values,price:'12',amount:'36'}}));};
 assert.equal(h.button('帶入進價'),undefined);h.click('編輯全部');h.edit('a 數量','3');h.field('a 數量').props.onBlur();await h.settle();
 assert.deepEqual(JSON.parse(JSON.stringify(requests)),[['a']]);assert.equal(h.field('a 單價').props.value,'12');assert.equal(h.calls.length,0);
 h.edit('b 數量','3');h.field('b 數量').props.onBlur();await h.settle();assert.equal(requests.length,1);assert.equal(h.field('b 單價').props.value,'5');
});

test('inventory refresh syncs idle devices and pauses during edits without losing drafts',async()=>{
 const h=harness({autoRefresh:true});h.tick();await h.settle();assert.equal(h.refreshes(),1);
 h.click('編輯全部');h.edit('a 數量','9');h.tick();h.focus();await h.settle();assert.equal(h.refreshes(),1);assert.equal(h.field('a 數量').props.value,'9');
 h.click('取消編輯');h.focus();await h.settle();assert.equal(h.refreshes(),2);
});

test('receipt homepage sends completed visible documents without selecting each item',async()=>{
 const h=harness();const sent=[];
 h.props.rows=[{...row('a'),meta:{batch:'one',ready:true}},{...row('b'),meta:{batch:'one',ready:true}},{...row('c'),meta:{batch:'two',ready:true}},{...row('d'),meta:{batch:'three',ready:false}}];
 h.props.submitEligible=r=>!!r.meta?.ready;h.props.submitBatchKey=r=>r.meta.batch;h.props.onSubmit=async rows=>sent.push(Array.from(rows,r=>r.id));h.render();
 assert.equal(h.button('送對帳單（2張）').props.disabled,false);
 h.click('送對帳單（2張）');await h.settle();assert.deepEqual(sent,[['a','b','c']]);
});

test('actual receipt sheet has clickable headings and retains draft, filter and selection on sorting',async()=>{
 const h=harness({scope:'receipt-store'});
 h.props.columns=[{key:'date',label:'日期',type:'date'},{key:'supplier',label:'供應商'},...columns];
 h.props.rows=[{...row('a'),meta:{batch:'one'},values:{...row('a').values,date:'2026-10-08',supplier:'Beta'}},{...row('a2'),meta:{batch:'one'},values:{...row('a2').values,date:'2026-10-08',supplier:'Beta'}},{...row('b'),meta:{batch:'two'},values:{...row('b').values,date:'2026-10-05',supplier:'Alpha'}}];
 const names=()=>nodes(h.render()).filter(n=>n.type==='input'&&String(n.props['aria-label']).startsWith('選取 ')&&n.props.type==='checkbox').map(n=>n.props['aria-label']);
 assert.deepEqual(names(),['選取 a','選取 a2','選取 b']);
 const headers=()=>nodes(h.render()).filter(n=>n.type==='th'&&n.props['aria-sort']);
 assert.equal(headers()[0].props['aria-sort'],'descending');
 h.field('選取 a').props.onChange({target:{checked:true}});h.click('編輯全部');h.edit('a 數量','9');
 h.field('切換排序方向').props.onClick();assert.deepEqual(names(),['選取 b','選取 a','選取 a2']);
 assert.equal(h.field('a 數量').props.value,'9');assert.equal(h.field('選取 a').props.checked,true);assert.equal(h.calls.length,0);
 h.field('依供應商排序').props.onClick();assert.deepEqual(names(),['選取 b','選取 a','選取 a2']);
 h.field('切換排序方向').props.onClick();assert.deepEqual(names(),['選取 a','選取 a2','選取 b']);
 h.edit('搜尋明細','a2');h.field('依品名排序').props.onClick();assert.deepEqual(names(),['選取 a2']);
 assert.equal(h.field('搜尋明細').props.value,'a2');assert.equal(h.calls.length,0);
});
test('receipt sort does not change other module headings or saved invoice line order',()=>{
 const h=harness({scope:'waste-store'});assert.equal(h.field('依品名排序'),undefined);
 const rows=[{...row('z'),meta:{batch:'a'}},{...row('a'),meta:{batch:'a'}},{...row('m'),meta:{batch:'b'}}];
 const before=JSON.stringify(rows);assert.deepEqual(helpers.sortReceiptSheetRows(rows,rows,'name','asc').map(r=>r.id),['m','z','a']);assert.equal(JSON.stringify(rows),before);
 const route=readFileSync(new URL('../app/pilot/authenticated-workspace.tsx',import.meta.url),'utf8');
 const unified=readFileSync(new URL('../app/pilot/unified-operations-workspace.tsx',import.meta.url),'utf8');
 assert.match(route,/sheetKind\)return[^\n]*UnifiedOperationsWorkspace/);assert.match(unified,/<OperationsSheet[\s\S]*scope=\{`\$\{kind\}-\$\{store.id\}`\}/);
});

test('receipt text sorting and compact toolbar preserve finance, category and import under More',async()=>{
 const h=harness({scope:'receipt-store'});h.props.reportLabel='未稅合計';h.props.columns=[...columns,{key:'category',label:'分類'}];h.props.reportSummary=()=>React.createElement('span',null,'含稅合計 NT$105');
 const tree=h.render();assert.ok(h.field('進貨明細排序'));assert.equal(nodes(tree).filter(n=>n.props.className==='sheet-sort-heading').length,0);assert.equal(nodes(tree).filter(n=>n.props.className==='sheet-report-row').length,0);
 const menu=nodes(tree).find(n=>n.props.className==='sheet-more-menu');assert.ok(nodes(menu).some(n=>n.props['aria-label']==='篩選分類'));assert.ok(nodes(menu).some(n=>n.type==='button'&&text(n)==='匯入'));assert.match(text(menu),/含稅合計 NT\$105/);
 const actionRow=nodes(tree).find(n=>n.props.className==='sheet-actions sheet-report-actions');assert.equal(actionRow.props.children.flatMap(nodes).filter(n=>n.type==='button'&&text(n)==='匯出').length,1);
 h.click('編輯全部');h.edit('a 數量','3');h.click('儲存');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].values.quantity,'3');
});

test('receipt category filter selects whole invoice tags, including labels containing punctuation',()=>{
 const h=harness({scope:'receipt-store'});h.props.columns=[...columns,{key:'receipt_categories',label:'貨單分類',readonly:true}];
 h.props.rows=[{...row('a'),values:{...row('a').values,name:'甲貨品',receipt_categories:'冷凍、冷藏、耗材'},meta:{batch:'invoice-a',receipt_categories:['冷凍、冷藏','耗材']}},{...row('b'),values:{...row('b').values,name:'乙貨品',receipt_categories:''},meta:{batch:'invoice-b',receipt_categories:[]}}];
 h.edit('篩選貨單分類','冷凍、冷藏');assert.match(h.text(),/甲貨品/);assert.doesNotMatch(h.text(),/乙貨品/);
 h.edit('篩選貨單分類','__uncategorized');assert.match(h.text(),/乙貨品/);assert.doesNotMatch(h.text(),/甲貨品/);
});

const receiptColumns=[
 {key:'date',label:'日期',type:'date'},
 {key:'supplier',label:'供應商'},
 {key:'receipt_categories',label:'貨單分類',readonly:true},
 {key:'name',label:'品名'},
 {key:'category',label:'分類',select:true,options:['食材','酒水','耗材','待分類']},
 {key:'quantity',label:'數量',type:'number'},
 {key:'unit',label:'單位',select:true,options:['包','公斤','瓶']},
 {key:'specification',label:'包裝內容（選填）'},
 {key:'price',label:'未稅單價',type:'number'},
 {key:'amount',label:'未稅金額',readonly:true},
 {key:'note',label:'備註'},
 {key:'review_status',label:'核對進度',readonly:true},
 {key:'finance_status',label:'對帳進度',readonly:true},
];
const receiptRow=(id,overrides={})=>({...row(id),meta:{batch:`invoice-${id}`,receipt_categories:['食材']},values:{...row(id).values,date:'2026-10-05',supplier:'供應商甲',receipt_categories:'食材',category:'食材',unit:'包',specification:'454克',note:'保留完整備註',review_status:'已完成核對',finance_status:'待對帳',...overrides}});
const receiptHarness=(count=1)=>harness({scope:'receipt-store',columns:receiptColumns,rows:Array.from({length:count},(_,i)=>receiptRow(`r${String(i).padStart(2,'0')}`))});
const receiptMainRows=h=>nodes(h.render()).filter(n=>n.type==='tr'&&nodes(n).some(c=>c.type==='td'&&c.props['data-column']==='name'));

test('receipt list keeps verification and invoice actions alongside optional item details',()=>{
 const h=receiptHarness(2);h.props.onSource=()=>{};h.props.rows[1]={...h.props.rows[1],meta:{batch:'invoice-r01',receipt_categories:['','待分類']},values:{...h.props.rows[1].values,specification:''}};
 const headings=()=>nodes(h.render()).filter(n=>n.type==='th').map(n=>n.props['data-column']);
 for(const key of ['receipt_categories','category','specification','note'])assert(!headings().includes(key),key);
 assert.deepEqual(headings().slice(-3),['review_status','source','actions']);
 assert.equal(nodes(h.render()).filter(n=>n.props?.['data-column']==='finance_status').length,0);
 const columnHeadings=nodes(h.render()).filter(n=>n.type==='th'&&['quantity','unit'].includes(n.props['data-column']));
 assert.deepEqual(columnHeadings.map(text),['數量','單位']);
 h.props.rows[0].values={...h.props.rows[0].values,quantity:'0.88',unit:'台斤'};
 const main=receiptMainRows(h);
 assert.deepEqual(nodes(main[0]).filter(n=>n.type==='td'&&['quantity','unit'].includes(n.props['data-column'])).map(text),['0.88','台斤']);
 const supplier=nodes(main[0]).find(n=>n.props['data-column']==='supplier'),name=nodes(main[0]).find(n=>n.props['data-column']==='name');
 assert.match(text(supplier),/供應商甲食材/);assert.match(text(name),/r00454克/);
 assert.equal(nodes(main[1]).filter(n=>n.props?.className==='receipt-category-tags').length,0);
 assert.equal(nodes(main[1]).filter(n=>n.type==='small'&&text(n)==='454克').length,0);
 assert.equal(nodes(h.render()).filter(n=>n.props?.className==='sheet-inline-details').length,0);
 h.field('顯示品項分類').props.onChange({target:{checked:true}});h.field('顯示備註').props.onChange({target:{checked:true}});
 assert(headings().includes('category'));assert(headings().includes('note'));
 assert.match(h.text(),/已完成核對/);assert.doesNotMatch(h.text(),/待對帳/);
});

test('receipt editing separates quantity and unit while hidden category, packaging and multiline notes are saved intact',async()=>{
 const h=receiptHarness();h.click('編輯全部');
 assert.equal(nodes(h.render()).filter(n=>n.props?.className==='sheet-inline-details').length,0,'editing all does not expand every row');
 const cells=nodes(receiptMainRows(h)[0]);
 const quantity=cells.find(n=>n.props['data-column']==='quantity');
 const unit=cells.find(n=>n.props['data-column']==='unit');
 assert(nodes(quantity).some(n=>n.type==='input'&&n.props['aria-label']==='r00 數量'));
 assert(nodes(unit).some(n=>n.type==='select'&&n.props['aria-label']==='r00 單位'));
 h.edit('r00 單位','公斤');h.edit('r00 數量','3');
 h.field('r00 更多明細（有備註）').props.onClick();h.edit('r00 備註','第一行\n第二行');h.edit('r00 包裝內容（選填）','每箱 12 公斤');h.edit('r00 分類','酒水');
 h.field('顯示品項分類').props.onChange({target:{checked:true}});h.field('顯示品項分類').props.onChange({target:{checked:false}});
 h.field('r00 更多明細（有備註）').props.onClick();assert.equal(h.field('r00 備註'),undefined);
 h.click('儲存');await h.settle();assert.equal(h.calls.length,1);
 const saved=h.calls[0].values;assert.equal(saved.unit,'公斤');assert.equal(saved.price,'5');assert.equal(saved.amount,'15');
 assert.equal(saved.category,'酒水');assert.equal(saved.specification,'每箱 12 公斤');assert.equal(saved.note,'第一行\n第二行');
 assert.equal(saved.purchase_price,undefined);assert.equal(saved.price_unit,undefined);
 assert.equal(saved.review_status,'已完成核對');assert.equal(saved.finance_status,'待對帳');
});

test('receipt single-row details can enter editing and retain a note when the details are closed',async()=>{
 const h=receiptHarness();h.field('r00 更多明細（有備註）').props.onClick();assert.match(h.text(),/保留完整備註/);assert.equal(h.field('r00 備註'),undefined);
 h.click('編輯此筆');h.edit('r00 備註','更新備註');h.field('r00 更多明細（有備註）').props.onClick();
 assert.ok(h.button('儲存變更'));h.click('儲存變更');await h.settle();assert.equal(h.calls[0].values.note,'更新備註');
});

test('receipt pagination retains all-filter totals and saves changes from multiple pages',async()=>{
 const h=receiptHarness(23);assert.equal(receiptMainRows(h).length,10);assert.match(h.text(),/NT\$ 230/);
 h.click('編輯全部');h.edit('r00 數量','3');h.click('下一頁');assert.equal(h.field('r00 數量'),undefined);h.edit('r10 數量','4');
 assert.match(h.text(),/NT\$ 245/);assert.match(text(h.field('編輯操作列')),/已修改 2 筆（全部頁面）/);
 h.click('儲存');await h.settle();assert.deepEqual(h.calls.map(r=>r.id),['r00','r10']);assert.equal(h.props.rows.length,23);
 h.click('上一頁');assert.equal(receiptMainRows(h).length,10);assert.match(h.text(),/NT\$ 245/);
});

test('receipt page selection is explicit and the main export still includes every filtered page',async()=>{
 const h=receiptHarness(23);h.field('選取本頁明細').props.onChange({target:{checked:true}});h.click('下一頁');
 assert.equal(h.field('選取本頁明細').props.checked,false);assert.match(h.text(),/已勾選 10 筆（含其他頁）/);
 h.field('選取 r10').props.onChange({target:{checked:true}});h.click('匯出');await h.settle();assert.equal(h.exports[0][0].length,23);
 assert.equal(h.exports[0][0][0]['數量'],'2');assert.equal(h.exports[0][0][0]['單位'],'包');
 h.click('匯出已選項目');await h.settle();assert.equal(h.exports[1][0].length,11);assert.equal(h.exports[1][0][0]['備註'],'保留完整備註');assert.equal(h.exports[1][0][0]['包裝內容（選填）'],'454克');
 h.click('選取全部篩選結果（23 筆）');assert.match(h.text(),/已勾選 23 筆（含其他頁）/);
 h.field('選取本頁明細').props.onChange({target:{checked:false}});assert.match(h.text(),/已勾選 13 筆（含其他頁）/);
 h.click('取消選取');assert.doesNotMatch(h.text(),/已勾選/);
});

test('receipt page sizes and filtering start on a valid page without discarding edits',()=>{
 const h=receiptHarness(23);h.click('下一頁');h.click('下一頁');assert.equal(receiptMainRows(h).length,3);
 h.edit('每頁筆數','20');assert.equal(receiptMainRows(h).length,20);h.click('下一頁');assert.equal(receiptMainRows(h).length,3);
 h.edit('搜尋明細','r00');assert.equal(receiptMainRows(h).length,1);assert.equal(h.button('上一頁').props.disabled,true);
 h.edit('搜尋明細','');h.edit('每頁筆數','50');assert.equal(receiptMainRows(h).length,23);
 h.click('編輯全部');h.edit('r22 數量','9');h.edit('每頁筆數','10');assert.equal(h.field('r22 數量'),undefined);assert.match(text(h.field('編輯操作列')),/已修改 1 筆/);
 h.click('下一頁');h.click('下一頁');assert.equal(h.field('r22 數量').props.value,'9');
});

test('receipt submit still covers all eligible documents across pages',async()=>{
 const h=receiptHarness(23),sent=[];h.props.submitEligible=()=>true;h.props.submitBatchKey=r=>r.meta.batch;h.props.onSubmit=async rows=>sent.push(rows.length);
 assert.ok(h.button('送對帳單（23張）'));h.click('送對帳單（23張）');await h.settle();assert.deepEqual(sent,[23]);
});

test('receipt add opens the shared entry route instead of creating a fresh inline document',()=>{
 const h=receiptHarness(),routes=[];h.props.onAdd=()=>routes.push('photos');h.props.addLabel='貨單建檔';h.click('貨單建檔');
 assert.deepEqual(routes,['photos']);assert.equal(h.calls.length,0);assert.equal(h.field('新增 品名'),undefined);assert.equal(h.storage.size,0);
 const unified=readFileSync(new URL('../app/pilot/unified-operations-workspace.tsx',import.meta.url),'utf8');
 assert.match(unified,/onAdd=\{kind==='receipt'\?\(\)=>onSpecial\('photos'\):undefined\}/);
 assert.match(unified,/category:kind==='receipt'\?'待分類':'食材'/);
});

test('changing a receipt unit keeps the entered price and rounded amount without inventing a costing basis',()=>{
 const original={quantity:'3',unit:'包',price:'2.335',amount:'7',category:'食材',specification:'每包 250 克',note:'整數付款'};
 const changed=helpers.changeReceiptSheetValues(original,'unit','公斤');
 assert.deepEqual(changed,{...original,unit:'公斤'});assert.deepEqual(original,{quantity:'3',unit:'包',price:'2.335',amount:'7',category:'食材',specification:'每包 250 克',note:'整數付款'});
 assert.equal(helpers.changeReceiptSheetValues(changed,'quantity','4').amount,'9.34');
});

test('silent draft writes and deletes cannot be reported as saved',()=>{
 const storage=new Map(),adapter={getItem:key=>storage.get(key)??null,setItem:()=>{},removeItem:()=>{}};
 assert.throws(()=>draftHelpers.writeSheetDraft(adapter,'draft',[row('a')],null),/DRAFT_UNAVAILABLE/);
 adapter.setItem=(key,value)=>storage.set(key,value);const saved=draftHelpers.writeSheetDraft(adapter,'draft',[row('a')],null);
 assert.throws(()=>draftHelpers.writeSheetDraft(adapter,'draft',[],saved.token),/DRAFT_UNAVAILABLE/);assert.equal(draftHelpers.readSheetDraft(adapter,'draft').rows[0].id,'a');
});

test('receipt source opens the selected row and is disabled while editing or loading',()=>{
 const h=harness({scope:'receipt-store',rows:[row('a'),row('b')]});
 const opened=[];
 h.props.onSource=selected=>opened.push(selected.id);
 const links=()=>nodes(h.render()).filter(n=>n.type==='button'&&text(n)==='查看貨單');
 assert.equal(links().length,2);
 assert.equal(links()[1].props['aria-haspopup'],'dialog');
 links()[1].props.onClick();
 assert.deepEqual(opened,['b']);
 h.props.loading=true;
 assert.equal(links()[1].props.disabled,true);
 h.props.loading=false;
 h.click('編輯全部');
 h.edit('a 數量','3');
 assert.equal(links()[1].props.disabled,true);
});

test('receipt detail opens the shared editor at the chosen line and retains batch editing',()=>{
 const h=harness({scope:'receipt-store',rows:[row('a'),{...row('b'),locked:true}]});
 h.props.openReceiptEditor=true;
 const opened=[];
 h.props.onSource=selected=>opened.push(selected.id);
 assert.ok(h.button('批次編輯'));
 assert.ok(h.button('查看貨單'));
 h.button('編輯貨單').props.onClick();
 assert.deepEqual(opened,['a']);
 h.field('a 更多明細').props.onClick();
 assert.equal(h.button('編輯此筆'),undefined);
});

test('late price response cannot overwrite a newer edit even after values return to the same selection',async()=>{
 const h=harness();h.props.rows[0]={...h.props.rows[0],values:{...h.props.rows[0].values,unit:'包',price:'',amount:''}};
 let resolve;h.props.onPrice=rows=>new Promise(done=>{resolve=()=>done(rows.map(r=>({...r,values:{...r.values,price:'12',amount:'36'}})));});
 h.click('編輯全部');h.edit('a 數量','3');h.field('a 數量').props.onBlur();
 h.edit('a 數量','4');h.edit('a 數量','3');resolve();await h.settle();
 assert.equal(h.field('a 單價').props.value,'');assert.equal(h.calls.length,0);
});
test('changing an automatic cost unit clears old money before save while manual basis remains editable',async()=>{
 const automatic={id:'a',values:{name:'a',quantity:'2',unit:'g',price:'0.3',amount:'0.6',purchase_price:'300',price_unit:'公斤',note:'〔進價來源：舊貨單〕'},meta:{costQuote:{price:.3,unit:'g'}}};
 const h=harness({rows:[automatic],columns:[...columns,{key:'unit',label:'單位'}]});
 h.click('編輯全部');h.edit('a 單位','公斤');
 assert.equal(h.field('a 單價').props.value,'');
 h.click('儲存變更');await h.settle();
 assert.equal(h.calls[0].values.price,'');assert.equal(h.calls[0].values.amount,'');assert.equal(h.calls[0].values.purchase_price,'');
 assert.equal(h.calls[0].meta.costQuote,undefined);assert(!h.calls[0].values.note.includes('舊貨單'));
 const manual=harness({rows:[{...automatic,meta:{}}],columns:[...columns,{key:'unit',label:'單位'}]});
 manual.click('編輯全部');manual.edit('a 單位','公斤');assert.equal(manual.field('a 單價').props.value,'300');
});

test('manual price edit removes automatic quote evidence before save',async()=>{
 const automatic={id:'a',values:{name:'a',quantity:'2',unit:'g',price:'0.48',amount:'0.96'},meta:{costQuote:{price:.48,unit:'g',reference_id:'receipt:line'}}};
 const h=harness({rows:[automatic]});h.click('編輯全部');h.edit('a 單價','0.6');
 h.click('儲存變更');await h.settle();
 assert.equal(h.calls[0].values.price,'0.6');assert.equal(h.calls[0].meta.costQuote,undefined);
});

test('a custom date range controls visible receipts, totals and export across month boundaries', async()=>{
 const rows=[
  receiptRow('before',{date:'2026-10-29',amount:'100'}),
  receiptRow('first',{date:'2026-10-30',amount:'10'}),
  receiptRow('last',{date:'2026-11-02',amount:'20'}),
  receiptRow('after',{date:'2026-11-03',amount:'200'}),
 ];
 const h=harness({scope:'receipt-store',rows,columns:receiptColumns});
 h.props.dateRange={from:'2026-10-30',to:'2026-11-02'};
 h.props.reportLabel='未稅合計';
 const text=h.text();
 assert.match(text,/first/);
 assert.match(text,/last/);
 assert.doesNotMatch(text,/before|after/);
 assert.match(text,/NT\$ 30/);
 h.click('匯出');await h.settle();
 assert.deepEqual(Array.from(h.exports[0][0],row=>row['資料編號']).sort(),['first','last']);
});

test('inventory lookup stages its price without closing the editor or losing other row changes',async()=>{
 const values={name:'麵粉',quantity:'2',unit:'包',price:'',purchase_price:'',price_unit:'包',amount:'',note:''};
 const h=harness({scope:'inventory-store',rows:[{id:'a',values},{id:'b',values:{...values,name:'其他',price:'3',purchase_price:'3',amount:'6'}}],
  columns:[{key:'name',label:'品名'},{key:'quantity',label:'數量',type:'number'},{key:'purchase_price',label:'進價',type:'number'},{key:'amount',label:'庫存金額',readonly:true}]});
 h.props.inventoryLayout=true;
 const choice={quote:{price:null,purchase:{unit:'包',amount:32,quantity:1}},automatic:false};
 let apply;
 h.props.onInventoryValuation=(target,stage)=>{assert.equal(target.id,'a');apply=stage;};
 h.click('編輯全部');
 h.edit('其他 數量','4');
 h.field('麵粉 查價').props.onClick();
 assert.equal(typeof apply,'function');
 apply(choice);
 assert.equal(h.calls.length,0);
 assert.equal(h.field('麵粉 計價單價').props.value,'32');
 assert.equal(h.field('其他 數量').props.value,'4');
 h.edit('麵粉 數量','2.3');
 assert.match(h.text(),/73.6/);
 h.click('儲存變更');await h.settle();
 assert.equal(h.calls.length,2);
 const picked=h.calls.find(r=>r.id==='a');
 assert.equal(picked.values.amount,'73.6');
 assert.equal(picked.inventoryValuation,choice);
});

test('back-office inventory keeps original purchase and pending conversion out of the subtotal',async()=>{
 const inventoryColumns=[
  {key:'code',label:'編碼'}, {key:'name',label:'品名'}, {key:'supplier',label:'供應商'},
  {key:'quantity',label:'期末庫存',type:'number'}, {key:'unit',label:'單位'},
  {key:'opening',label:'期初庫存',readonly:true}, {key:'purchase_price',label:'進價'},
  {key:'amount',label:'庫存金額',readonly:true}, {key:'note',label:'備註'},
 ];
 const inventoryRow=(id,values)=>({...row(id),values:{...row(id).values,...values}});
 const priced=inventoryRow('priced',{code:'A-001',name:'內場起司',official_name:'貨單起司 250g',supplier:'甲商',category:'食材',unit:'罐',inventory_spec:'250g/罐',price:'450',amount:'900',catalog_date:'2026-01-14',price_source:'盤點保存單價 · 2026-01-14',note:'原備註'});
 const pending=inventoryRow('pending',{code:'A-010',name:'內場紅酒',official_name:'甲牌紅酒 4L',supplier:'甲商',inventory_category:'酒水・料理用',unit:'盒',price:'',amount:'999',price_pending:'conversion',original_purchase:'NT$ 800／桶'});
 const zero=inventoryRow('zero',{code:'A-003',name:'零庫存',supplier:'乙商',category:'食材',unit:'瓶',quantity:'0',price:'0',amount:'0'});
 const h=harness({scope:'inventory-store',rows:[priced,pending,zero],columns:inventoryColumns});
 const lookups=[];
 Object.assign(h.props,{title:'庫存明細',inventoryLayout:true,inventoryBackoffice:true,reportLabel:'庫存總金額',onInventoryValuation:r=>lookups.push(r.id)});
 const heading=()=>nodes(h.render()).find(n=>n.props?.className==='inventory-backoffice-total');
 const amountCells=()=>nodes(h.render()).filter(n=>n.type==='td'&&n.props['data-column']==='amount').map(text);
 assert.match(text(heading()),/已計價小計 NT\$ 900/);
 assert.deepEqual(amountCells().sort(),['NT$ 0','NT$ 900','—'].sort());
 const headings=()=>nodes(h.render()).filter(n=>n.type==='th'&&n.props['data-column']).map(text);
 assert.deepEqual(headings(),['品號','貨單品名','規格','進價','期末庫存','庫存金額']);
 assert.match(h.text(),/貨單起司 250g門市別名　內場起司/);
 const pricedRow=nodes(h.render()).find(n=>n.type==='tr'&&text(n).startsWith('A-001'));
 assert.deepEqual(nodes(pricedRow).filter(n=>n.type==='td').map(text),['A-001','貨單起司 250g門市別名　內場起司','250g/罐','450','2 罐','NT$ 900']);
 assert.match(nodes(pricedRow).find(n=>n.props?.['data-column']==='purchase_price').props.title,/每罐.*盤點保存單價/);
 priced.values.receipt_price='900';
 priced.values.receipt_unit='箱';
 const packRow=nodes(h.render()).find(n=>n.type==='tr'&&text(n).startsWith('A-001'));
 const packPrice=nodes(packRow).find(n=>n.props?.['data-column']==='purchase_price');
 assert.equal(text(packPrice),'900／箱');
 assert.match(packPrice.props.title,/每箱/);
 assert.match(text(heading()),/已計價小計 NT\$ 900/);
 const details=()=>h.field('貨單起司 250g 更多明細');
 assert.equal(details().props['aria-expanded'],false);
 details().props.onClick();
 assert.equal(details().props['aria-expanded'],true);
 assert.match(h.text(),/原備註/);
 assert.match(h.text(),/盤點保存單價 · 2026-01-14/);
 assert.equal(nodes(h.render()).find(n=>n.type==='tr'&&n.props.className==='sheet-inline-details').props.children.props.colSpan,6);
 details().props.onClick();
 assert.equal(details().props['aria-expanded'],false);
 h.props.inventoryOpening={visible:true,onChange(){}};
 assert.deepEqual(headings(),['品號','貨單品名','規格','進價','期初庫存','期末庫存','庫存金額']);
 h.props.inventoryOpening.visible=false;
 assert.match(h.text(),/單位待核原進價 NT\$ 800／桶/);
 h.click('單位待核');
 assert.deepEqual(lookups,['pending']);
 h.edit('供應商','甲商');
 h.edit('搜尋明細','Ａ-０１０');
 assert.deepEqual(amountCells(),['—']);
 assert.doesNotMatch(text(heading()),/NT\$ 999/);
 h.click('匯出');
 await h.settle();
 assert.equal(h.exports[0][0][0]['資料編號'],'pending');
 assert.equal(h.calls.length,0);
});

test('inventory invoice display prefers the linked verified batch and ignores unrelated or unreviewed invoices',()=>{
 const entry=(id,overrides={})=>({
  batch_id:id,record_state:'LIVE',review_completed:true,receipt_date:'2026-10-01',supplier_name:'甲商',
  lines:[{product_id:'product-a',product_name:'現場品名',supplier_item_name:'原始貨單名',specification:'4 L'}],
  ...overrides,
 });
 const lines=stockDisplay.stockReceiptLines([
  entry('chosen'),
  entry('pending',{pending:true,receipt_date:'2026-10-14'}),
  entry('unrelated',{lines:[{product_id:'product-b',product_name:'相似貨單名稱'}]}),
 ]);
 assert.equal(lines.length,2);
 assert.deepEqual(stockDisplay.stockReceiptDisplay({product_id:'product-a',price_batch_id:'chosen'},'',undefined,lines,['甲商']),
  {name:'原始貨單名',spec:'4L'});
 assert.deepEqual(stockDisplay.stockReceiptDisplay({product_id:'missing'},'',undefined,lines,['甲商']),{name:'',spec:''});
 assert.equal(stockDisplay.stockCategory('食材',['食材'],'陳年紅酒醋'),'食材');
 assert.equal(stockDisplay.stockCategory('酒水',['食材','吧台'],'白酒'),'酒水');
});

test('inventory package specs use known package units without inferring a denominator',()=>{
 assert.equal(stockDisplay.stockPackageSpecification('250公克','罐'),'250g/罐');
 assert.equal(stockDisplay.stockPackageSpecification('250克／罐','盒'),'250g/罐');
 assert.equal(stockDisplay.stockPackageSpecification('1000 克','包'),'1000g/包');
 assert.equal(stockDisplay.stockPackageSpecification('750毫升','公斤'),'750ml');
 assert.equal(stockDisplay.stockPackageSpecification('大顆','袋'),'大顆');
 assert.equal(stockDisplay.stockPackageSpecification(null,'袋'),'');
 const receipt=stockDisplay.stockReceiptLines([{
  batch_id:'current',record_state:'LIVE',review_completed:true,receipt_date:'2026-11-10',supplier_name:'甲商',
  lines:[{product_id:'product-a',product_name:'起司',specification:'1kg',unit:'公斤',
   supplier_item_specification:'250克',supplier_item_unit:'罐'}],
 }]);
 assert.equal(receipt[0].spec,'250g/罐');
});

test('receipt summary uses the filtered period before pagination and opens the original line',async()=>{
 const garlic=[
  receiptLine('1',{quantity:'0.75',amount:'84'}),
  receiptLine('2'),
  receiptLine('3',{date:'2026-11-14',quantity:'0.5',amount:'56'}),
  receiptLine('4',{date:'2026-11-14'}),
 ];
 const other=Array.from({length:12},(_,index)=>receiptLine('other-'+index,{name:'其他'+index}));
 const h=harness({scope:'receipt-store',rows:[garlic[0],...other,...garlic.slice(1),receiptLine('outside',{date:'2026-10-01'})]});
 const opened=[];
 Object.assign(h.props,{dateRange:{from:'2026-11-01',to:'2026-11-30'},onSource:row=>opened.push(row.id),
  receiptSummary:{active:false,onChange(active){h.props.receiptSummary.active=active;}}});
 assert.equal(h.button('逐筆明細').props['aria-pressed'],true);
 h.click('品項加總');
 assert.match(h.text(),/共 13 項・16 筆進貨/);
 h.edit('搜尋明細','大蒜仁');
 assert.match(h.text(),/2\.01 台斤/);
 assert.match(h.text(),/225\.12/);
 assert.match(h.text(),/共 1 項・4 筆進貨/);
 h.field('大蒜仁 4 筆原始明細').props.onClick();
 assert.equal(h.field('大蒜仁 4 筆原始明細').props['aria-expanded'],true);
 assert.equal(nodes(h.render()).filter(node=>node.type==='button'&&text(node)==='查看貨單').length,4);
 h.click('查看貨單');
 assert.deepEqual(opened,['1']);
 h.click('匯出明細');
 await h.settle();
 assert.equal(h.exports[0][0].length,4);
 h.click('逐筆明細');
 assert.equal(h.button('逐筆明細').props['aria-pressed'],true);
 assert.ok(h.field('選取 大蒜仁'));
});

test('receipt summary isolates supplier, unit, specification, handling and conflicting identities',()=>{
 const lines=[
  receiptLine('matched',{},'ingredient-1'),
  receiptLine('alias',{name:'去皮蒜仁'},'ingredient-1'),
  receiptLine('legacy'),
  receiptLine('supplier',{supplier:'另一家'}),
  receiptLine('unit',{unit:'公斤'}),
  receiptLine('spec',{specification:'特大'}),
  receiptLine('custody',{handling:'CUSTODY_RELEASE',amount:'0'}),
  receiptLine('missing',{name:'蘋果',quantity:'',amount:''}),
 ];
 const groups=helpers.summarizeReceiptSheetRows(lines,'date','desc');
 assert.equal(groups.length,6);
 assert.deepEqual(groups[0].rows.map(row=>row.id),['matched','alias','legacy']);
 assert.equal(groups.find(group=>group.rows[0].id==='custody').missingAmount,0);
 const missing=groups.find(group=>group.rows[0].id==='missing');
 assert.equal(missing.missingAmount,1);
 assert.equal(missing.missingQuantity,1);
 const ambiguous=helpers.summarizeReceiptSheetRows([...lines,receiptLine('conflict',{},'ingredient-2')],'date','desc');
 assert.equal(ambiguous.length,8);
 assert.deepEqual(ambiguous.find(group=>group.rows.some(row=>row.id==='legacy')).rows.map(row=>row.id),['legacy']);
});
