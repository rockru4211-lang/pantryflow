import {ReceiptEntryCache,accessLost} from '../lib/receipt-entry-cache.ts';
import * as quickHelpers from '../lib/catalog-quick-pick.ts';
import {SUPPLIER_CATEGORIES,supplierCategory} from '../lib/supplier-categories.ts';
import * as categories from '../lib/receipt-categories.ts';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {runInNewContext} from 'node:vm';import React from 'react';import ts from 'typescript';
import * as h from '../lib/receipt-review.ts';
import * as matchingHelpers from '../lib/receipt-ingredient-matching.ts';
import * as sourceAge from '../lib/ingredient-source-age.ts';
import * as custody from '../lib/custody-reminders.ts';
import * as workflow from '../lib/receipt-workflow.ts';import * as history from '../lib/receipt-supplier-items.ts';import {accountMoney} from '../lib/receipt-accounting.ts';
const source=fs.readFileSync(new URL('../app/pilot/receipt-review-workbench.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('x.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ReceiptReviewWorkbench');
const code=ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const row={batch_id:'a',supplier_name:'甲',receipt_date:'2026-09-01',document_number:'A',net:100,tax:5,total:105,adjustment:0,adjustment_note:'',note:'',revision:4,source_fingerprint:'version',can_edit:true,record_state:'LIVE',pending:false,status:'CHECKED',lines:[{row_key:'line-1',product_name:'麵粉',specification:'',quantity:2,unit:'包',unit_price:50,subtotal:100,category:'食材',note:''}],documents:[]};
function nodes(t){return Array.isArray(t)?t.flatMap(nodes):t&&typeof t==='object'?[t,...nodes(t.props?.children)]:[];}function text(n){return typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(text).join(''):n?.props?text(n.props.children):'';}
function harness(props={}){const states=[],refs=[],calls=[],saved=[],added=[],created=[],effects=[];let si=0,ri=0,id=0,fail=false,fresh=row,readRows=null,supplierRows=[],supplierEditable=false,custodyRows=[],sharedRows=[],matching={ingredients:[],bindings:[]};const scope={ReceiptEntryCache,accessLost,setInterval:()=>1,clearInterval:()=>{},ReceiptDuplicateCheck:"Pair",operationDeadline:run=>run(new AbortController().signal),supabase:{rpc:(name,args)=>({abortSignal:()=>props.catalogRpc(name,args)})},CatalogMenu:"CatalogMenu",CatalogDialog:"CatalogDialog",...quickHelpers,...sourceAge,WorkDayPicker:"WorkDayPicker",Fragment:React.Fragment,...categories,...matchingHelpers,SUPPLIER_CATEGORIES,supplierCategory,ReceiptStoreField:()=>null,ReceiptEntryMore:()=>null,readScopedReceiptAccounts:async()=>readRows||[fresh],receiptRead:async()=>({data:{fields:[],suppliers:supplierRows,editable:supplierEditable}}),readIngredientMatching:async()=>matching,readSharedReceiptProducts:async()=>sharedRows,receiptReadError:()=>'讀取失敗',createReceiptSupplier:async(store,name,id,category)=>{created.push({store,name,id,category});if(fail)throw Error('NETWORK');return {id:'new-supplier',name,is_active:true,supplier_category:category};},ReceiptPackageInput:()=>null,UnitSelect:()=>null,costingUnits:['公斤','台斤','瓶','包'],useCustodyReminders:()=>({rows:custodyRows,tags:[],error:''}),ReceiptReminderBadge:()=>null,exports:{},React,beginReceiptManualReview:async()=>'manual-run',addReceiptDraftRow:async(s,b,r,id)=>{added.push({s,b,r,id});if(fail)throw Error('NETWORK');return id;},...h,...history,...custody,...workflow,accountMoney,ReceiptHandlingFields:()=>null,ReceiptSourceViewer:()=>null,ReceiptRetakeDialog:()=>null,AbortController,crypto:{randomUUID:()=>String(++id)},Event,removeDuplicateReceipt:props.removeDuplicateReceipt,window:{addEventListener(){},removeEventListener(){},confirm:props.confirm||(()=>false),dispatchEvent:()=>{}},useState:x=>{const i=si++;if(!(i in states))states[i]=typeof x==='function'?x():x;return [states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},useRef:x=>{const i=ri++;return refs[i]||(refs[i]={current:x});},useEffect(fn){effects.push(fn);},useLayoutEffect:fn=>fn(),useCallback:fn=>fn,createReceiptSamePhoto:async(s,b,d,r)=>{calls.push({s,b,d,r});if(fail)throw Error('NETWORK');return {source_account:row,account:{...row,batch_id:'child',lines:[],supplier_name:''}};},correctReceiptStore:async(s,b,t,d,r)=>{calls.push({s,b,t,d,r});if(fail)throw Error('NETWORK');return {...row,moved_to_store_id:t};},saveReceiptReview:async(s,b,d,r)=>{calls.push({s,b,d,r});if(fail)throw Error('NETWORK');return {...row,receipt_categories:d.receipt_categories??row.receipt_categories,edit_revision:1,review_completed:d.review_completed===true,status:d.checked?'CHECKED':'UNCHECKED'};}};runInNewContext(code,scope);const render=()=>{si=0;ri=0;return scope.ReceiptReviewWorkbench({storeId:'store',batchId:'a',nextId:'b',...props,onClose:()=>saved.push('close'),onSaved:(r,n)=>saved.push({r,n})});};render();states[0]=row;states[1]=h.reviewDraft(row);states[2]=JSON.stringify(states[1]);if(!props.manualEntry)states[16]=[];return {states,calls,saved,added,created,effects,setRows:rows=>readRows=rows,setSuppliers:(rows,editable=false)=>{supplierRows=rows;supplierEditable=editable;},setCustody:rows=>custodyRows=rows,setMatching:value=>matching=value,setShared:rows=>sharedRows=rows,render,setFresh:value=>fresh=value,fail:v=>fail=v,find:f=>nodes(render()).find(f),button:l=>nodes(render()).find(n=>n.type==='button'&&(text(n)===l||l==='儲存'&&text(n)==='儲存待補'))};}
const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
test('retake uses the selected original page, preserves the editor, and skips a waiting receipt without completing it',()=>{
 const next=[];
 const x=harness({manualEntry:true,onNavigate:id=>next.push(id)});
 const first={id:'first',name:'first.jpg',path:'first',mime_type:'image/jpeg',page_order:1};
 const second={id:'second',name:'second.jpg',path:'second',mime_type:'image/jpeg',page_order:2};
 x.states[0]={...row,documents:[first,second],status:'UNCHECKED'};
 const note=()=>x.find(n=>n.props?.['aria-label']==='貨單對帳備註');
 const action=page=>x.find(n=>n.props?.documentAction).props.documentAction(page);
 const dialog=()=>x.find(n=>n.props?.onRequested);
 note().props.onChange({target:{value:'待保留明細'}});
 action(second).props.onClick();
 assert.equal(dialog(),undefined);
 assert.match(text(x.render()),/請先儲存目前明細/);
 assert.equal(x.states[1].note,'待保留明細');
 assert.equal(x.calls.length,0);
 x.states[2]=JSON.stringify(x.states[1]); // simulate a previously saved draft
 action(second).props.onClick();
 assert.equal(dialog().props.documentId,'second');
 dialog().props.onRequested('second',true);
 assert.equal(dialog(),undefined);
 assert.match(text(x.render()),/原先的原因與說明已保留/);
 assert.equal(action(second).props.disabled,true);
 assert.equal(action(first).props.disabled,false);
 assert.equal(x.states[1].note,'待保留明細');
 assert.equal(x.button('儲存').props.disabled,false);
 assert.equal(x.button('完成建檔並下一張 →'),undefined);
 x.button('下一張 →').props.onClick();
 assert.deepEqual(next,['b']);
 assert.equal(x.calls.length,0);
 assert.equal(x.saved.length,0);
 x.states[0]={...x.states[0],received_at:'2026-09-09'};
 assert.equal(x.find(n=>n.props?.documentAction),undefined);
});
test('actual completed-receipt editor exposes quantity, tax, metadata and notes together',()=>{const x=harness();assert.ok(x.find(n=>n.props?.['aria-label']==='第 1 筆 數量'));assert.ok(x.find(n=>n.props?.['aria-label']==='貨單稅額'));assert.equal(x.find(n=>n.type==='fieldset').props.disabled,false);assert.equal(x.button('完成對帳'),undefined);});
test('failed correction preserves inputs and reuses request token; success alone advances',async()=>{const x=harness();x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'保留我的輸入'}});x.fail(true);x.button('儲存').props.onClick();await settle();assert.equal(x.states[1].note,'保留我的輸入');assert.equal(x.saved.length,0);assert.match(x.states[4],/輸入仍保留/);x.fail(false);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.saved[0].n,false);});
test('optional tax saves and advances without financial completion',async()=>{const x=harness();x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:''}});assert.equal(x.button('完成對帳'),undefined);x.button('關閉').props.onClick();assert.equal(x.saved.length,0);x.button('完成建檔').props.onClick();await settle();assert.equal(x.calls[0].d.tax,null);assert.equal(x.calls[0].d.checked,false);assert.equal(x.saved[0].n,false);assert.ok(!x.saved.includes('close'));});

test('adding and removing an accidental row does not write until save',()=>{
 const x=harness({manualEntry:true});x.button('＋ 輸入下一項').props.onClick();assert.equal(x.states[1].lines.length,2);assert.equal(x.calls.length,0);assert.equal(x.added.length,0);
 x.find(n=>n.props?.['aria-label']==='刪除第 2 筆').props.onClick();assert.equal(x.states[1].lines.length,1);assert.equal(x.calls.length,0);
 x.button('復原上一項').props.onClick();assert.equal(x.states[1].lines.length,2);assert.ok(x.states[1].lines[1].row_key.startsWith('local-'));
});
test('remove existing line and undo preserves values and order; failed structural save keeps draft and token',async()=>{
 const x=harness({manualEntry:true});x.find(n=>n.props?.['aria-label']==='刪除第 1 筆').props.onClick();assert.equal(x.states[1].lines.length,0);
 x.button('復原上一項').props.onClick();assert.equal(x.states[1].lines[0].product_name,'麵粉');assert.equal(x.states[1].lines[0].quantity,'2');
 x.find(n=>n.props?.['aria-label']==='刪除第 1 筆').props.onClick();x.button('＋ 輸入下一項').props.onClick();x.fail(true);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.removed_row_keys[0],'line-1');assert.ok(x.calls[0].d.lines[0].row_key.startsWith('local-'));assert.equal(x.saved.length,0);
 x.fail(false);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.saved.length,1);
});
test('partial entry save remains separate from financial reconciliation',async()=>{
 const x=harness({manualEntry:true});x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:''}});x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.tax,null);assert.equal(x.calls[0].d.entry_completed,undefined);assert.equal(x.calls[0].d.checked,false);assert.equal(x.saved[0].n,false);
});
test('posted and custody linked lines cannot be deleted',()=>{
 const x=harness({manualEntry:true});x.states[0]={...x.states[0],receipt_status:'COMPLETED'};assert.equal(x.find(n=>n.props?.['aria-label']==='刪除第 1 筆').props.disabled,true);assert.equal(x.button('＋ 輸入下一項'),undefined);
 x.states[0]={...x.states[0],receipt_status:'READY_FOR_REVIEW'};x.states[1].lines[0].custody_reminder_id='linked';assert.equal(x.find(n=>n.props?.['aria-label']==='刪除第 1 筆').props.disabled,true);
});

for(const manualEntry of [true,false])test(`entry and accounting share layout and completion behavior (${manualEntry})`,async()=>{
 const x=harness({manualEntry});assert.equal(x.find(n=>n.type==='dialog').props['aria-label'],'貨單核對');assert.match(x.find(n=>n.type==='dialog').props.className,/receipt-unified-workbench/);
 assert.equal(x.find(n=>n.props?.['aria-label']==='調整貨單與明細寬度').props['aria-valuenow'],27);
 assert.equal(x.button('＋ 新增一列'),undefined);assert.ok(x.button('＋ 輸入下一項'));assert.ok(x.button('儲存'));
 x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:''}});
 x.fail(true);x.button('完成建檔').props.onClick();await settle();assert.equal(x.saved.length,0);assert.equal(x.states[1].tax,'');
 x.fail(false);x.button('完成建檔').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.saved[0].n,false);assert.ok(!x.saved.includes('close'));assert.equal(x.calls[1].d.checked,false);assert.equal(x.calls[1].d.entry_completed,true);assert.equal(x.calls[1].d.review_completed,true);assert.equal(x.calls[1].d.reviewed,undefined);assert.equal(x.calls[1].d.confirm_received,undefined);
});
test('previous navigation saves first, stays on failure and retries the same request',async()=>{
 const navigated=[];const x=harness({manualEntry:true,nextId:null,previousId:'older',onNavigate:id=>navigated.push(id)});
 assert.equal(x.button('下一張').props.disabled,true);
 x.find(n=>n.type==='WorkDayPicker'&&n.props.label==='貨單日期').props.onChange('2026-09-02');
 x.fail(true);x.button('上一張').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.equal(x.states[1].date,'2026-09-02');
 x.fail(false);x.button('上一張').props.onClick();await settle();assert.deepEqual(navigated,['older']);assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.calls[1].d.review_completed,undefined);
});

test('missing prices stay saveable and completion does not post physical receipt',async()=>{
 const x=harness({manualEntry:true});x.find(n=>n.props?.['aria-label']==='第 1 筆 未稅單價').props.onChange({target:{value:''}});
 x.button('完成建檔').props.onClick();await settle();assert.equal(x.calls.length,0);assert.equal(x.button('確認收貨'),undefined);
 x.fail(true);x.button('儲存').props.onClick();await settle();assert.equal(x.saved.length,0);
 x.fail(false);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.calls[1].d.confirm_received,undefined);assert.equal(x.calls[1].d.review_completed,undefined);assert.equal(x.calls[1].d.lines[0].unit_price,null);
});
test('incomplete quantities remain saveable but cannot complete review',async()=>{
 const x=harness({manualEntry:true});x.find(n=>n.props?.['aria-label']==='第 1 筆 數量').props.onChange({target:{value:''}});x.button('完成建檔').props.onClick();await settle();assert.equal(x.calls.length,0);assert.match(x.states[4],/有效數量/);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.lines[0].quantity,null);
});
test('received records expose price supplementation without another receiving action',()=>{
 const x=harness({manualEntry:true});x.states[0]={...x.states[0],receipt_status:'COMPLETED',received_at:'2026-10-14'};
 assert.equal(x.button('確認收貨'),undefined);assert.equal(x.find(n=>n.props?.['aria-label']==='第 1 筆 數量').props.disabled,true);assert.equal(x.find(n=>n.props?.['aria-label']==='第 1 筆 未稅單價').props.disabled,false);
});
test('finance can reconcile from the shared workbench once the saved amounts are ready',async()=>{
 const x=harness({manualEntry:true});x.states[0]={...x.states[0],status:'UNCHECKED',review_completed:true};
 assert.equal(x.button('完成對帳').props.disabled,false);
 x.button('完成對帳').props.onClick();await settle();
 assert.equal(x.calls[0].d.checked,true);
 assert.equal(x.calls[0].d.review_completed,undefined);
 x.states[0]={...x.states[0],status:'MISSING',review_completed:true,tax:null,total:100};
 x.states[1]=h.reviewDraft(x.states[0]);x.states[2]=JSON.stringify(x.states[1]);
 assert.equal(x.button('完成對帳').props.disabled,true);
 assert.match(text(x.render()),/待補稅額/);
});

test('a printed total stays intact when the statement later provides tax',async()=>{
 const x=harness({manualEntry:true});x.states[0]={...x.states[0],source_total:105};
 x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:'0'}});
 assert.equal(x.find(n=>n.props?.['aria-label']==='貨單含稅金額').props.value,'105');
 x.button('儲存').props.onClick();await settle();
 assert.equal(x.calls[0].d.tax,0);assert.equal(x.calls[0].d.total,105);
});

test('tax input immediately fills the total and save carries it without an apply button',async()=>{
 const x=harness();x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:'10'}});
 assert.equal(x.find(n=>n.props?.['aria-label']==='貨單含稅金額').props.value,'110');assert.equal(x.button('帶入含稅金額'),undefined);
 x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.total,110);assert.equal(x.calls[0].d.tax,10);
});

test('footer shows printed total and optional-tax rounding does not block save',async()=>{
 const x=harness({manualEntry:true});x.states[1].lines[0]={...x.states[1].lines[0],quantity:'3.51',unit_price:'880',subtotal:'3088.8'};x.states[1].total='';
 x.find(n=>n.props?.['aria-label']==='貨單稅額').props.onChange({target:{value:'154'}});
 assert.equal(x.states[1].total,'3243');assert.match(text(x.render()),/應付金額NT\$.*3,243/);
 assert.doesNotMatch(text(x.render()),/四捨五入調整|未稅進位|原單差額/);assert.match(text(x.render()),/明細小計NT\$.*3,089/);
 assert.deepEqual(nodes(x.find(n=>n.type==='footer')).filter(n=>n.type==='button').map(text),['儲存','完成建檔']);
 x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.total,3243);assert.equal(x.calls[0].d.lines[0].subtotal,3088.8);
});

test('quick create supplier preserves invoice input on failure and retries once',async()=>{
 const x=harness();x.setSuppliers([],true);x.effects[1]();await settle();
 x.find(n=>n.props?.['aria-label']==='貨單供應商').props.onChange({target:{value:'新廠商'}});
 x.find(n=>n.props?.['aria-label']==='貨單供應商').props.onFocus();
 assert.equal(x.find(n=>n.props?.['aria-label']==='新供應商分類'),undefined);
 assert.equal(x.button('儲存並帶入'),undefined);
 x.button('＋ 新增廠商').props.onClick();
 assert.equal(x.find(n=>n.props?.['aria-label']==='新廠商名稱').props.value,'新廠商');
 x.find(n=>n.props?.['aria-label']==='新供應商分類').props.onChange({target:{value:'酒水'}});
 x.fail(true);x.button('儲存並帶入').props.onClick();await settle();assert.equal(x.states[1].supplier,'新廠商');assert.equal(x.calls.length,0);
 x.fail(false);x.button('儲存並帶入').props.onClick();await settle();assert.equal(x.created.length,2);assert.equal(x.created[0].id,x.created[1].id);assert.equal(x.created[1].category,'酒水');assert.equal(x.find(n=>n.props?.['aria-label']==='編輯供應商分類').props.value,'酒水');
 x.find(n=>n.props?.['aria-label']==='貨單供應商').props.onFocus();assert.ok(x.button('新廠商'));assert.equal(x.button('儲存並帶入'),undefined);
});

test('loaded unnamed supplier is not an endless loading indicator',()=>{const x=harness();x.states[0]={...x.states[0],supplier_name:''};x.states[1]={...x.states[1],supplier:''};assert.equal(x.find(n=>n.props?.['aria-label']==='貨單供應商').props.value,'');assert.doesNotMatch(text(x.render()),/讀取貨單…/);});
test('opening a receipt never automatically takes over and stops OCR',()=>{assert.doesNotMatch(source,/beginReceiptManualReview/);});
test('recognition recovery is disabled for already saved or received records',()=>{const x=harness();x.states[0]={...x.states[0],edit_revision:2};const panel=x.find(n=>n.props?.onResult);assert.equal(panel.props.hasSavedData,true);});

test('incoming recognition keeps unsaved edits and requires explicit replacement',async()=>{
 const x=harness();x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'不能蓋掉'}});
 x.setFresh({...row,source_fingerprint:'new-ocr',lines:[{...row.lines[0],product_name:'新辨識品項'}]});
 x.find(n=>n.props?.onResult).props.onResult();await settle();
 assert.equal(x.states[1].note,'不能蓋掉');assert.ok(x.button('套用辨識結果'));
 x.button('套用辨識結果').props.onClick();assert.equal(x.states[1].note,'不能蓋掉');
 x.button('保留目前輸入').props.onClick();assert.equal(x.button('套用辨識結果'),undefined);
});
test('incoming recognition fills an untouched editor',async()=>{
 const x=harness();x.setFresh({...row,source_fingerprint:'new-ocr',lines:[{...row.lines[0],product_name:'新辨識品項'}]});
 x.find(n=>n.props?.onResult).props.onResult();await settle();assert.equal(x.states[1].lines[0].product_name,'新辨識品項');
 assert.equal(x.states[2],JSON.stringify(x.states[1]));
});

test('receipt unit dropdown includes custom units across lines and saved store choices',()=>{
 const x=harness();const picker=()=>x.find(n=>n.props?.ariaLabel==='第 1 筆 單位');
 picker().props.onUnitAdded('趟');assert.ok(picker().props.units.includes('趟'));
 picker().props.onChange('趟');assert.equal(picker().props.value,'趟');
});

test('complete and next advances only after confirmed save without closing or posting finance',async()=>{
 const navigated=[];const x=harness({manualEntry:true,onNavigate:id=>navigated.push(id)});
 assert.equal(x.button('下一張').props.disabled,false);
 x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'連續建檔'}});
 x.fail(true);x.button('完成建檔並下一張 →').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.equal(x.states[1].note,'連續建檔');
 x.fail(false);x.button('完成建檔並下一張 →').props.onClick();await settle();
 assert.deepEqual(navigated,['b']);assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.calls[1].d.review_completed,true);assert.equal(x.calls[1].d.checked,false);assert.equal(x.calls[1].d.confirm_received,undefined);assert.ok(!x.saved.includes('close'));
});
test('last completion remains in the editor and plain Save never navigates',async()=>{
 const navigated=[];const x=harness({manualEntry:true,nextId:null,onNavigate:id=>navigated.push(id)});
 x.button('儲存').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.ok(!x.saved.includes('close'));
 x.button('完成建檔').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.ok(!x.saved.includes('close'));assert.match(text(x.render()),/已完成建檔/);
});

test('selecting a supplier displays a read-only classification and persists it across retries',async()=>{
 const x=harness(),current={...row,edit_revision:0,status:'UNCHECKED',supplier_name:'',receipt_categories:[]};
 x.states[0]=current;x.states[1]=h.reviewDraft(current);x.render();
 x.setSuppliers([{id:'supplier',name:'豪野鴨',supplier_category:'食材'},{id:'wine',name:'酒商',supplier_category:'酒水'}]);
 x.effects[1]();await settle();
 const supplier=()=>x.find(n=>n.props?.['aria-label']==='貨單供應商');
 supplier().props.onFocus();x.button('豪野鴨').props.onClick();
 const category=()=>x.find(n=>n.props?.['aria-label']==='貨單分類');
 assert.equal(category().type,'div');assert.equal(text(category()),'食材依供應商帶入');
 supplier().props.onChange({target:{value:'酒'}});
 assert.equal(category(),undefined);
 x.button('酒商').props.onClick();assert.equal(text(category()),'酒水依供應商帶入');
 x.button('包裝、分類、備註與寄庫').props.onClick();
 assert.equal(category().type,'div');
 x.fail(true);x.button('儲存').props.onClick();await settle();
 assert.deepEqual(Array.from(x.states[1].receiptCategories),['酒水']);
 x.fail(false);x.button('儲存').props.onClick();await settle();
 assert.equal(x.calls[0].r,x.calls[1].r);
 assert.deepEqual(Array.from(x.calls[1].d.receipt_categories),['酒水']);
 assert.equal(x.calls[1].d.lines[0].category,'食材');
});

test('received invoices keep their stored tags and lock the supplier and received quantities',()=>{
 const x=harness(),current={...row,received_at:'2026-10-17',receipt_categories:['食材','舊標籤']};
 x.states[0]=current;x.states[1]=h.reviewDraft(current);
 assert.equal(text(x.find(n=>n.props?.['aria-label']==='貨單分類')),'食材、舊標籤');
 assert.equal(x.find(n=>n.props?.['aria-label']==='貨單供應商').props.disabled,true);
 assert.equal(x.find(n=>n.props?.['aria-label']==='第 1 筆 數量').props.disabled,true);
});

test('store correction is a header field and saves with the current draft atomically',async()=>{
 const x=harness();const field=x.find(n=>n.type?.name==='ReceiptStoreField');assert.ok(field);assert.equal(field.props.value,'store');assert.ok(nodes(x.find(n=>n.props?.className==='receipt-entry-metadata')).some(n=>n.type===field.type));
 field.props.onChange('target');x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'移轉保留'}});
 x.fail(true);x.button('儲存').props.onClick();await settle();assert.equal(x.saved.length,0);assert.equal(x.find(n=>n.type?.name==='ReceiptStoreField').props.value,'target');
 x.fail(false);x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.calls[1].t,'target');assert.equal(x.calls[1].d.note,'移轉保留');assert.ok(x.saved.includes('close'));
});

test('same photo stays in More; failed atomic creation preserves draft and retry token before navigating to blank child',async()=>{
 const navigated=[];const x=harness({onNavigate:id=>navigated.push(id)});x.states[0]={...row,documents:[{id:'doc',path:'original',name:'receipt.jpg'}]};
 const more=x.find(n=>n.props?.onResult);assert.ok(nodes(more).some(n=>text(n)==='同照片新增貨單'));
 x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'保留第一張'}});
 x.fail(true);x.button('同照片新增貨單').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.equal(x.states[1].note,'保留第一張');assert.equal(x.saved.length,0);
 x.fail(false);x.button('同照片新增貨單').props.onClick();await settle();assert.equal(x.calls[0].r,x.calls[1].r);assert.equal(x.calls[1].d.note,'保留第一張');assert.deepEqual(navigated,['child']);assert.equal(x.saved[1].r.lines.length,0);
});
test('same-photo creation does not rewrite a clean source and is hidden without originals or edit permission',async()=>{
 const x=harness({onNavigate:()=>{}});assert.equal(x.button('同照片新增貨單'),undefined);x.states[0]={...row,documents:[{id:'doc',path:'original'}]};x.button('同照片新增貨單').props.onClick();await settle();assert.equal(x.calls[0].d,null);x.states[0]={...x.states[0],can_edit:false};assert.equal(x.button('同照片新增貨單'),undefined);
});

test('supplier master wins over past invoices and resolves a complete alias',async()=>{
 const x=harness(),current={...row,edit_revision:0,status:'UNCHECKED',supplier_name:'舊甲',receipt_categories:[],lines:[{...row.lines[0],category:'待分類'}]};
 x.states[0]=current;x.states[1]=h.reviewDraft(current);x.render();
 x.setRows([current,{...current,batch_id:'history',edit_revision:1,receipt_categories:['酒水']}]);
 x.effects[0]();await settle();assert.deepEqual(Array.from(x.states[1].receiptCategories),[]);
 x.setSuppliers([{id:'supplier',name:'甲',aliases:['舊甲'],supplier_category:'食材'}]);x.effects[1]();await settle();
 assert.deepEqual(Array.from(x.states[1].receiptCategories),['食材']);
 assert.equal(x.states[1].lines[0].category,'食材');
 assert.equal(x.states[1].lines[0].unit_price,'50');assert.equal(x.calls.length,0);
});

test('late matching data prioritizes the item category without rewriting its identity or price',async()=>{
 const x=harness(),current={...row,edit_revision:0,status:'UNCHECKED',receipt_categories:[],lines:[{...row.lines[0],product_name:'洗碗精',unit:'瓶',category:'待分類'}]};
 x.states[0]=current;x.states[1]=h.reviewDraft(current);x.render();
 x.setSuppliers([{id:'supplier',name:'甲',supplier_category:'食材'}]);x.effects[1]();await settle();assert.equal(x.states[1].lines[0].category,'食材');
 x.setMatching({ingredients:[{id:'cleaner',name:'洗碗精',unit:'瓶',category:'耗材',aliases:[]}],bindings:[]});x.effects[2]();await settle();
 assert.equal(x.states[1].lines[0].category,'耗材');assert.equal(x.states[1].lines[0].categorySource,'item');assert.equal(x.states[1].lines[0].ingredient_id,undefined);assert.equal(x.states[1].lines[0].unit_price,'50');assert.equal(x.calls.length,0);
});

test('a user-selected unclassified item survives invoice changes and async category loading',async()=>{
 const x=harness(),current={...row,edit_revision:0,status:'UNCHECKED',receipt_categories:[],lines:[{...row.lines[0],category:'待分類'}]};
 x.states[0]=current;x.states[1]=h.reviewDraft(current);
 x.button('包裝、分類、備註與寄庫').props.onClick();
 x.find(n=>n.props?.['aria-label']==='第 1 筆 分類').props.onChange({target:{value:'待分類'}});
 x.setSuppliers([{id:'supplier',name:'甲',supplier_category:'食材'}]);x.effects[1]();await settle();assert.equal(x.states[1].lines[0].category,'待分類');
 x.button('儲存').props.onClick();await settle();assert.equal(x.calls[0].d.lines[0].category,'待分類');assert.equal('categorySource' in x.calls[0].d.lines[0],false);
});

test('editing an older invoice preserves its tags and saved line classifications',async()=>{
 const x=harness(),saved={...row,edit_revision:2,receipt_categories:['酒水'],lines:[{...row.lines[0],category:'待分類'}]};
 x.states[0]=saved;x.states[1]=h.reviewDraft(saved);x.render();x.setSuppliers([{id:'supplier',name:'甲',supplier_category:'食材'}]);x.effects[1]();await settle();
 assert.deepEqual(Array.from(x.states[1].receiptCategories),['酒水']);
 assert.equal(text(x.find(n=>n.props?.['aria-label']==='貨單分類')),'酒水');
 x.button('＋ 輸入下一項').props.onClick();assert.equal(x.states[1].lines[1].category,'酒水');
 x.button('儲存').props.onClick();await settle();
 assert.equal(x.calls[0].d.lines[0].category,'待分類');
 assert.deepEqual(Array.from(x.calls[0].d.receipt_categories),['酒水']);
});

test('supplier data resolving after initial receipt loading works even before the next render',async()=>{
 const x=harness(),current={...row,edit_revision:0,status:'UNCHECKED',receipt_categories:[],lines:[{...row.lines[0],category:'待分類'}]};
 x.states[0]=null;x.states[1]=null;x.render();x.setRows([current]);
 x.effects[3]();await settle();
 x.setSuppliers([{id:'supplier',name:'甲',supplier_category:'酒水'}]);x.effects[1]();await settle();
 assert.deepEqual(Array.from(x.states[1].receiptCategories),['酒水']);assert.equal(x.states[1].lines[0].category,'酒水');
});

test('matching supplier alias offers the canonical choice without duplicate creation',async()=>{
 const x=harness();x.setSuppliers([{id:'canonical',name:'正式廠商',aliases:['舊別名']}],true);x.effects[1]();await settle();
 x.find(n=>n.props?.['aria-label']==='貨單供應商').props.onChange({target:{value:'舊別'}});
 assert.ok(x.button('正式廠商'));assert.equal(x.button('儲存並帶入'),undefined);
 x.button('正式廠商').props.onClick();assert.equal(x.states[1].supplier,'正式廠商');assert.equal(x.created.length,0);
});

test('折讓按需展開，不影響下一張，重開有折讓的貨單可移除',()=>{
 const props={batchId:'a'},x=harness(props);
 const field=()=>x.find(n=>n.props?.['aria-label']==='整單折讓');
 const before=JSON.stringify(x.states[1]);
 assert.equal(field(),undefined);
 x.button('＋ 折讓').props.onClick();
 assert.equal(JSON.stringify(x.states[1]),before);
 assert.equal(field().props.value,'');
 assert.equal(x.button('＋ 折讓'),undefined);
 props.batchId='b';
 x.states[0]={...row,batch_id:'b'};
 assert.equal(field(),undefined);
 const saved=h.reviewPayload(row,h.setReceiptDocumentDiscount(h.reviewDraft(row),'AMOUNT','15'),false);
 x.states[1]=h.reviewDraft({...row,...saved});
 assert.equal(field().props.value,'15');
 field().props.onChange({target:{value:''}});
 assert.ok(field());
 field().props.onChange({target:{value:'20'}});
 x.button('⊖ 移除').props.onClick();
 assert.equal(field(),undefined);
 assert.ok(x.button('＋ 折讓'));
 assert.equal(h.reviewPayload(row,x.states[1],false).total,105);
});
test('整單折讓只扣一次，保留進價、運費及重開後的應付金額',()=>{
 const x=harness();
 assert.doesNotMatch(text(x.render()),/折後單價|套用折扣|運費不打折/);
 const base={...row,total:6350,tax:0,lines:[['小軟法',175,28],['法棍',10,130],['運費',1,150]].map(([product_name,quantity,unit_price],i)=>({...row.lines[0],row_key:'r'+i,product_name,quantity,unit_price,subtotal:quantity*unit_price,handling:i===2?'FREIGHT':'NORMAL'}))};
 x.states[1]=h.reviewDraft(base);
 const change=value=>x.find(n=>n.props?.['aria-label']==='整單折讓').props.onChange({target:{value}});
 x.button('＋ 折讓').props.onClick();
 change('390');
 const saved=h.reviewPayload(base,x.states[1],false);
 assert.deepEqual(saved.lines.map(l=>[l.unit_price,l.subtotal]),[[28,4900],[130,1300],[150,150]]);
 assert.deepEqual([saved.adjustment,saved.total],[-390,5960]);
 x.states[1]=h.reviewDraft({...base,...saved});
 assert.equal(h.reviewPayload(base,x.states[1],false).total,5960);
 change('');
 assert.equal(h.reviewPayload(base,x.states[1],false).total,6350);
});

test('custody is set under More per line and can complete with or without the printed balance',async()=>{
 for(const [input,expected] of [['48',48],['0',0],['',null]]){
  const x=harness({manualEntry:true});
  const source={...row,status:'UNCHECKED',tax:null,total:null,lines:[
   {...row.lines[0],product_name:'加拿大頂級鴨肝切片',quantity:1,unit_price:null,subtotal:null},
   {...row.lines[0],row_key:'line-2',product_name:'無鹽奶油',quantity:2},
  ]};
  x.states[0]=source;x.states[1]=h.reviewDraft(source);x.states[2]=JSON.stringify(x.states[1]);
  const fields=index=>x.find(n=>n.props?.index===index&&n.props?.line?.row_key===source.lines[index].row_key);
  assert.equal(fields(0).props.editing,false);
  x.button('包裝、分類、備註與寄庫').props.onClick();
  assert.equal(fields(0).props.editing,true);
  fields(0).props.onChange('handling','CUSTODY_RELEASE');
  fields(0).props.onChange('custody_remaining',input);
  assert.equal(fields(1).props.line.handling,undefined);
  x.button('完成建檔').props.onClick();await settle();
  const [custody,regular]=x.calls[0].d.lines;
  assert.equal(custody.custody_remaining,expected);
  assert.equal(custody.quantity,1);
  assert.equal(custody.custody_reminder_id,'');
  assert.equal(custody.custody_lot_id,'');
  assert.equal(custody.unit_price,null);
  assert.equal(custody.subtotal,0);
  assert.equal(regular.custody_remaining,undefined);
  assert.equal(x.calls[0].d.review_completed,true);
  assert.equal(x.calls[0].d.checked,false);
 }
});

test('catalog exclusion previews blank OCR rows and requires confirmation before editing the draft',async()=>{
 const x=harness({manualEntry:true});
 const source={...row,receipt_status:'READY_FOR_REVIEW',lines:[
  {...row.lines[0],row_key:'line-1',product_name:'預印飼料',quantity:null,unit:'3KG',unit_price:null,subtotal:null},
  {...row.lines[0],row_key:'line-2',product_name:'預印鈣粉',quantity:null,unit:'20KG',unit_price:null,subtotal:null},
  {...row.lines[0],row_key:'line-3',product_name:'蝸牛肉'},
 ]};
 x.states[0]=source;x.states[1]=h.reviewDraft(source);x.states[2]=JSON.stringify(x.states[1]);
 x.button('批次排除未採購列').props.onClick();
 assert.match(text(x.find(n=>n.props?.['aria-label']==='預覽排除未採購列')),/預印飼料.*預印鈣粉/);
 assert.doesNotMatch(text(x.find(n=>n.props?.['aria-label']==='預覽排除未採購列')),/蝸牛肉/);
 assert.equal(x.button('排除已勾選 0 列').props.disabled,true);
 x.button('全選建議排除列').props.onClick();
 x.button('排除已勾選 2 列').props.onClick();
 assert.equal(x.calls.length,0);
 assert.deepEqual(Array.from(x.states[1].lines,l=>l.product_name),['蝸牛肉']);
 x.button('儲存').props.onClick();await settle();
 assert.deepEqual(Array.from(x.calls[0].d.removed_row_keys),['line-1','line-2']);
});

test('the workbench offers a shared item by code and uses its standard name without copying a price',async()=>{
 const x=harness();
 x.setShared([{id:'shared',name:'黃檸檬',product_code:'BH-012',base_unit:'台斤',specification:''}]);
 x.effects[7]();await settle();
 const name=()=>x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
 x.states[1].lines[0]={...x.states[1].lines[0],unit:'',specification:'',unit_price:'',subtotal:''};
 name().props.onChange({target:{value:'BH-012'}});
 assert.match(text(x.render()),/兩店共用品項/);
 const choice=x.find(n=>n.type==='button'&&text(n).includes('黃檸檬')&&!text(n).includes('BH-012'));
 assert.ok(choice);
 choice.props.onClick();
 assert.equal(x.states[1].lines[0].product_name,'黃檸檬');
 assert.equal(x.states[1].lines[0].unit,'台斤');
 assert.equal(x.states[1].lines[0].unit_price,'');
});

test('a confirmed new ingredient and a deferred match pass distinct choices to receipt completion',async()=>{
 for(const choice of ['＋ 新增「蝸牛（小）」','保留原單品名，稍後核對']){
  const x=harness();
  const field=x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
  field.props.onChange({target:{value:'蝸牛（小）'}});
  x.button(choice).props.onClick();
  const isNew=choice.includes('新增');
  assert.match(text(x.render()),isNew?/新增/:/品項待核對/);
  x.button('完成建檔').props.onClick();await settle();
  const saved=x.calls[0].d;
  assert.equal(saved.review_completed,true);
  assert.equal(saved.lines[0].create_ingredient,isNew);
  assert.equal(saved.lines[0].ingredient_match_pending,isNew?undefined:true);
  assert.equal(saved.lines[0].unit_price,50);
 }
});

test('the workbench confirms a close supplier name once and reuses the saved alias on a later receipt',async()=>{
 const originalName='細糖1K 台糖sugar';
 const alternate='細糖1K 台糖sugar · 1K';
 const ingredient={id:'sugar',ingredient_code:'F001465',catalog_code:'CP-0071',name:originalName,unit:'包',category:'食材',aliases:[]};
 const binding={supplier:row.supplier_name,name:originalName,unit:'包',specification:'1000克',ingredient_id:ingredient.id,revision:1};
 for(const remembered of [false,true]){
  const x=harness({manualEntry:true});
  x.states[16]=[];
  x.setMatching({ingredients:[ingredient],bindings:[binding,...(remembered?[{...binding,name:alternate}]:[])]});
  x.effects[2]();await settle();
  x.states[1].lines[0]={...x.states[1].lines[0],product_name:'',unit:'包',specification:'1公斤'};
  const input=x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
  const raw=remembered?'細糖１Ｋ台糖ＳＵＧＡＲ · １Ｋ':alternate;
  input.props.onChange({target:{value:raw}});
  if(!remembered){
   const suggestion=x.find(n=>n.type==='button'&&text(n).includes('可能是同一品項')&&text(n).includes('CP-0071'));
   assert.ok(suggestion);
   assert.equal(x.states[1].lines[0].ingredient_id,undefined);
   suggestion.props.onClick();
  }
  x.button('完成建檔').props.onClick();await settle();
  const [saved]=x.calls[0].d.lines;
  assert.equal(saved.ingredient_id,ingredient.id);
  assert.equal(saved.supplier_item_name,raw);
  assert.equal(saved.product_name,raw);
  assert.equal(saved.unit_price,50);
 }
});

test('confirmed supplier matches display specification ahead of code without repeating the history choice',async()=>{
 const x=harness();
 x.setShared([
  {id:'a',name:'蘿莉塔娜礦泉水',product_code:'W1',base_unit:'瓶',specification:'750ml'},
  {id:'b',name:'蘿莉塔娜氣泡水',product_code:'W2',base_unit:'瓶',specification:'750ml'},
 ]);
 x.setRows([row,{...row,batch_id:'old',lines:[{...row.lines[0],product_name:'蘿莉塔娜氣泡水',unit:'瓶',specification:'750毫升'}]}]);
 x.effects[0]();x.effects[7]();await settle();
 x.states[1].lines[0]={...x.states[1].lines[0],unit:'瓶',specification:''};
 const name=()=>x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
 name().props.onChange({target:{value:'蘿莉塔娜'}});
 name().props.onFocus({currentTarget:{select(){}}});await settle();
 const picker=x.find(n=>n.props?.['aria-label']==='品項快選');
 const choices=nodes(picker).filter(n=>n.type==='button');
 assert.match(text(picker),/本供應商已核對.*氣泡水.*兩店共用品項.*礦泉水/);
 assert.deepEqual(choices.slice(0,2).map(text),['蘿莉塔娜氣泡水750ml · 瓶 · W2','蘿莉塔娜礦泉水750ml · 瓶 · W1']);
 assert.equal(choices.filter(choice=>text(choice).includes('氣泡水')).length,1);
});

test('cash discount leaves the purchase price intact',async()=>{
 const x=harness();
 x.button('＋ 折讓').props.onClick();
 x.find(n=>n.props?.['aria-label']==='整單折讓').props.onChange({target:{value:'15'}});
 x.button('儲存').props.onClick();
 await settle();
 const saved=x.calls[0].d;
 assert.deepEqual([saved.adjustment,saved.total,saved.lines[0].unit_price,saved.lines[0].discount],[-15,90,50,null]);
 assert.equal(saved.receipt_entry_metadata.discount.amount,15);
});

test('equipment classification replaces inventory fields and completes with the uploaded original intact',async()=>{
 const x=harness();
 const current={...row,status:'UNCHECKED',documents:[{id:'doc',name:'source.jpg',path:'source'}],checked_at:null};
 x.states[0]=current;
 x.states[1]=h.reviewDraft(current);
 x.states[2]=JSON.stringify(x.states[1]);
 x.find(n=>n.props?.['aria-label']==='單據性質').props.onChange({target:{value:'MAINTENANCE'}});
 const name=x.find(n=>n.type==='label'&&text(n)==='設備名稱').props.children[1];
 name.props.onChange({target:{value:'製冰機'}});
 assert.equal(x.find(n=>n.props?.['aria-label']==='第 1 筆 數量'),undefined);
 assert.equal(x.find(n=>n.props?.documents)?.props.documents[0].id,'doc');
 x.button('完成建檔').props.onClick();
 await settle();
 assert.equal(x.calls[0].d.receipt_entry_metadata.equipment.kind,'MAINTENANCE');
 assert.equal(x.calls[0].d.receipt_entry_metadata.equipment.name,'製冰機');
 assert.deepEqual(Array.from(x.calls[0].d.removed_row_keys),['line-1']);
 assert.equal(x.calls[0].d.lines.length,0);
 assert.equal(x.calls[0].d.review_completed,true);
});

test('a line opened from purchase details stays identifiable while ordinary receipts can be saved and reconciled',async()=>{
 const x=harness({initialRowKey:'line-1'});
 const invoice={...row,status:'UNCHECKED'};
 x.states[0]=invoice;x.states[1]=h.reviewDraft(invoice);x.states[2]=JSON.stringify(x.states[1]);
 const target=x.find(n=>n.props?.['data-receipt-row']==='line-1');
 assert.equal(target.props.className,'receipt-focused-row');
 assert.equal(target.props.tabIndex,-1);
 x.button('完成建檔').props.onClick();await settle();
 assert.equal(x.calls[0].d.review_completed,true);
 assert.equal(x.calls[0].d.checked,false);
 assert.equal(x.button('完成建檔'),undefined);
 x.button('完成對帳').props.onClick();await settle();
 assert.equal(x.calls[1].d.checked,true);
 assert.equal(x.calls[1].d.total,105);
 assert.equal(x.calls[1].d.lines[0].subtotal,100);
});


test('header next skips a clean receipt without completing it or writing data',()=>{
 const navigated=[],x=harness({manualEntry:true,previousId:'older',positionLabel:'37 / 85',onNavigate:id=>navigated.push(id)});
 x.button('下一張').props.onClick();assert.deepEqual(navigated,['b']);assert.equal(x.calls.length,0);assert.equal(x.saved.length,0);
});
test('header next saves partial edits first, preserves them on failure and retries without completing entry',async()=>{
 const navigated=[],x=harness({manualEntry:true,onNavigate:id=>navigated.push(id)});
 x.find(n=>n.props?.['aria-label']==='第 1 筆 未稅單價').props.onChange({target:{value:''}});
 x.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'單價待補'}});
 x.fail(true);x.button('下一張').props.onClick();await settle();assert.deepEqual(navigated,[]);assert.equal(x.states[1].note,'單價待補');assert.equal(x.states[1].lines[0].unit_price,'');
 x.fail(false);x.button('下一張').props.onClick();x.button('下一張').props.onClick();await settle();
 assert.deepEqual(navigated,['b']);assert.equal(x.calls.length,2);assert.equal(x.calls[0].r,x.calls[1].r);
 assert.equal(x.calls[1].d.lines[0].unit_price,null);assert.equal(x.calls[1].d.review_completed,undefined);assert.equal(x.calls[1].d.entry_completed,undefined);assert.equal(x.calls[1].d.confirm_received,undefined);assert.ok(!x.saved.includes('close'));
});
test('header next disables at the final receipt and while a save is in flight',async()=>{
 const x=harness({manualEntry:true,nextId:null,onNavigate:()=>assert.fail('must not navigate')});assert.equal(x.button('下一張').props.disabled,true);x.button('下一張').props.onClick();assert.equal(x.calls.length,0);
 const y=harness({manualEntry:true,onNavigate:()=>{}});y.find(n=>n.props?.['aria-label']==='貨單對帳備註').props.onChange({target:{value:'暫存'}});y.button('下一張').props.onClick();assert.equal(y.button('下一張').props.disabled,true);await settle();
});

test('same-photo completion excludes unpurchased catalog rows before opening a fresh supplier',async()=>{
 const next=[];
 const x=harness({manualEntry:true,onNavigate:id=>next.push(id)});
 x.states[0]={...row,documents:[{id:'photo',path:'photo.jpg',page_order:1}],status:'UNCHECKED'};
 x.states[1].lines.push({...x.states[1].lines[0],row_key:'local-catalog-42',product_name:'沒有買',quantity:'',subtotal:''});
 x.button('儲存・同照再建').props.onClick();
 await settle();
 assert.equal(x.calls[0].d.review_completed,true);
 assert.deepEqual(Array.from(x.calls[0].d.lines,l=>l.product_name),['麵粉']);
 assert.deepEqual(next,['child']);
});

test('quick pick ranks this supplier, collapses duplicates and keeps the approved number and purchase price',()=>{
 const x=harness({manualEntry:true});
 const item={source_row:6,supplier_name:'甲',item_name:'乾蔥進口',item_code:'CP-0012',purchase_unit:'台斤',specification:'',listed_price:79,category:'食材'};
 x.states[16]=[{...item,supplier_name:'乙',source_row:7,listed_price:99},item,{...item,source_row:8,item_name:'乾蔥舊',archived:true}];
 x.states[1].lines=[];
 x.button('＋ 輸入下一項').props.onClick();
 const name=x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
 name.props.onChange({target:{value:'乾蔥'}});
 const options=nodes(x.render()).filter(n=>n.props?.className==='receipt-quick-option');
 assert.equal(options.length,1);
 assert.match(text(options[0]),/乾蔥進口CP-0012.*79／台斤/);
 options[0].props.onClick();
 const l=x.states[1].lines[0];
 assert.deepEqual([l.product_name,l.ingredient_code,l.unit_price,l.unit],['乾蔥進口','CP-0012','79','台斤']);
 assert.equal(x.find(n=>n.props?.className==='receipt-common-options'),undefined);
});

test('IME confirmation cannot create a line and a new item survives later unit and packaging edits',()=>{
 const x=harness();
 const input=x.find(n=>n.props?.['aria-label']==='第 1 筆 品名');
 input.props.onChange({target:{value:'黃檸檬'}});
 input.props.onKeyDown({key:'Enter',nativeEvent:{isComposing:true}});
 assert.ok(!x.states[1].lines[0].create_ingredient);
 x.button('＋ 新增「黃檸檬」').props.onClick();
 x.find(n=>n.props?.ariaLabel==='第 1 筆 單位').props.onChange('台斤');
 x.find(n=>n.props?.label==='第 1 筆 包裝內容').props.onChange('600克');
 assert.equal(x.states[1].lines[0].create_ingredient,true);
 assert.equal(x.states[1].lines[0].supplier_item_unit,'台斤');
 assert.equal(x.states[1].lines[0].supplier_item_specification,'600克');
});

test('catalog actions can be opened without selecting a line and old codes resolve to the keeper',()=>{
 const x=harness({manualEntry:true});
 const keeper={source_row:210,supplier_name:'甲',item_name:'馬鈴薯',item_code:'CP-0229',can_manage:true,purchase_unit:'斤',specification:'',listed_price:48,category:'食材',
  catalog_aliases:[{name:'馬鈴薯(進)',code:'CP-0230'}]};
 x.states[16]=[keeper,{...keeper,archived:true,source_row:212,item_code:'CP-0231',item_name:'馬鈴薯去皮',catalog_aliases:[]}];
 for(const term of ['馬鈴薯(進)','CP-0230']){
  x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onChange({target:{value:term}});
  const options=nodes(x.render()).filter(n=>n.props?.className==='receipt-quick-option');
  assert.equal(options.length,1);assert.match(text(options[0]),/CP-0229/);
  assert.equal(x.find(n=>n.props?.className==='receipt-create-option'),undefined);
 }
 const before=JSON.stringify(x.states[1]);
 x.find(n=>n.type==='CatalogMenu').props.open({row:keeper,action:'merge'});
 x.find(n=>n.type==='CatalogDialog').props.close();
 assert.equal(JSON.stringify(x.states[1]),before);assert.equal(x.calls.length,0);
});

test('測試廠商 selects 5% on the discounted document, and manual tax stays on this bill',async()=>{
 const x=harness({manualEntry:true});
 x.setSuppliers([{id:'test',name:'測試廠商',aliases:['測試別名'],receipt_tax_policy:'ADD5'},{id:'other',name:'乙'}],true);
 x.effects[1]();await settle();
 const base={...row,supplier_name:'',tax:null,total:null,status:'UNCHECKED',lines:[
  {...row.lines[0],quantity:8,unit_price:1000,subtotal:8000},
  {...row.lines[0],row_key:'line-2',quantity:3,unit_price:500,subtotal:1500}]};
 x.states[0]=base;x.states[1]=h.reviewDraft(base);
 const change=(label,value)=>x.find(n=>n.props?.['aria-label']===label).props.onChange({target:{value}});
 const amounts=()=>[x.states[1].tax,x.states[1].total];
 change('貨單供應商','測');assert.equal(x.states[1].tax,'');
 x.button('測試廠商').props.onClick();assert.deepEqual(amounts(),['475','9975']);
 const saved=h.reviewPayload(base,x.states[1],false);
 assert.equal(saved.receipt_entry_metadata.taxPolicy,'ADD5');assert.equal(saved.total,9975);
 const before=x.states[1];
 const discounted=h.applyReceiptTax(h.setReceiptDocumentDiscount(before,'AMOUNT','100'),before);
 assert.deepEqual([discounted.tax,discounted.total],['470','9870']);
 change('第 1 筆 數量','9');assert.deepEqual(amounts(),['525','11025']);
 change('貨單供應商','乙');assert.equal(x.states[1].tax,'');
 change('貨單供應商','測試別名');assert.deepEqual(amounts(),['525','11025']);
 change('貨單稅額','524');assert.deepEqual(amounts(),['524','11024']);
 change('第 1 筆 數量','8');assert.deepEqual(amounts(),['524','10024']);
 assert.equal(x.states[1].entryMetadata.taxPolicy,'MANUAL');
 change('貨單計稅方式','ADD5');assert.deepEqual(amounts(),['475','9975']);
});
test('supplier defaults never reprice saved receipts, incomplete lines or printed totals',async()=>{
 const x=harness();
 x.setSuppliers([{id:'a',name:'甲',receipt_tax_policy:'ADD5'}]);x.effects[1]();await settle();
 assert.equal(x.states[1].entryMetadata.taxPolicy,undefined);
 const old=h.reviewDraft({...row,tax:11,total:111});
 const next={...old,entryMetadata:{taxPolicy:'ADD5'}};
 assert.equal(h.applyReceiptTax(next,old,true).total,'111');
 assert.equal(h.applyReceiptTax(h.changeReviewLine(next,0,'quantity',''),old).tax,'');
 for(const [taxPolicy,tax] of [['MONTHLY',''],['EXEMPT','0']]){
  const draft=h.applyReceiptTax({...old,entryMetadata:{taxPolicy}},old);
  assert.equal(draft.tax,tax);assert.equal(draft.total,'100');
 }
});

test('sponsorship preserves quantities, suppresses price history, and retains its nature on reopen',async()=>{
 const x=harness({manualEntry:true});
 const choose=value=>x.find(n=>n.props?.['aria-label']==='單據性質').props.onChange({target:{value}});
 choose('n:贊助');
 const payload=h.reviewPayload(row,x.states[1],false);
 assert.equal(payload.receipt_entry_metadata.nature,'贊助');
 assert.equal(payload.receipt_entry_metadata.skipPrice,true);
 assert.equal(payload.lines[0].quantity,2);
 const saved={...row,receipt_entry_metadata:payload.receipt_entry_metadata};
 assert.equal(h.reviewDraft(saved).entryMetadata.nature,'贊助');
 assert.equal(history.supplierItems([saved],'甲','other').length,0);
 choose('n:雜購');
 assert.equal(x.states[1].entryMetadata.skipPrice,true);
 x.find(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked===false).props.onChange({target:{checked:true}});
 assert.equal(x.states[1].entryMetadata.skipPrice,false);
 choose('PURCHASE');assert.equal(x.states[1].entryMetadata.nature,undefined);
});
test('code lookup matches a package suffix only with a unique compatible unit and specification',()=>{
 const x=harness({manualEntry:true});
 const item={source_row:1,item_name:'測試麵粉 450克',item_code:'CP-9000',purchase_unit:'包',supplier_name:'甲',specification:'450克',listed_price:null};
 x.states[16]=[item];x.states[1].lines[0].product_name='測試麵粉';x.states[1].lines[0].specification='450克';
 const status=()=>nodes(x.render()).filter(n=>n.type==='small'&&n.props.className==='receipt-discount-hint').map(text);
 assert.ok(status().includes('CP-9000'));
 x.states[16].push({...item,source_row:2,item_code:'CP-9001'});
 assert.ok(!status().includes('CP-9000'));
 x.states[16]=[item];x.states[1].lines[0].unit='箱';assert.ok(!status().includes('CP-9000'));
});

test('duplicate removal confirms the current batch, skips draft save and advances only after success',async()=>{
 const removed=[],next=[],requests=[];let agree=false,fail=true;
 const x=harness({manualEntry:true,confirm:prompt=>{assert.match(prompt,/RC-test/);return agree;},
  removeDuplicateReceipt:async(...args)=>{requests.push(args);if(fail)throw Error('network');},
  onRemoved:id=>removed.push(id),onNavigate:id=>next.push(id)});
 x.states[0]={...row,batch_number:'RC-test',status:'UNCHECKED'};
 const remove=()=>x.button('刪除重複貨單').props.onClick();
 remove();assert.equal(requests.length,0);
 agree=true;remove();await settle();assert.deepEqual(removed,[]);assert.deepEqual(next,[]);
 assert.match(text(x.render()),/未能確認刪除/);
 fail=false;remove();remove();await settle();
 assert.deepEqual(requests,[['store','a','RC-test'],['store','a','RC-test']]);
 assert.deepEqual(removed,['a']);assert.deepEqual(next,['b']);assert.equal(x.calls.length,0);
});
test('duplicate removal never offers a posted, read-only or already removed receipt',()=>{
 const x=harness({manualEntry:true});
 for(const state of [{received_at:'today'},{receipt_status:'COMPLETED'},{can_edit:false},{record_state:'REMOVED'},{lines:[{...row.lines[0],custody_posted:true}]}]){
  x.states[0]={...row,...state};assert.equal(x.button('刪除重複貨單'),undefined);
 }
});
test('receipt subtotal and saved total round down below half, keeping original line precision',async()=>{
 const x=harness({manualEntry:true});
 x.states[1].lines[0]={...x.states[1].lines[0],quantity:'1',unit_price:'13951.3992',subtotal:'13951.3992'};
 x.states[1].total='';x.states[1].tax='';
 assert.match(text(x.render()),/明細小計NT\$\s*13,951(?!\.)/);
 assert.doesNotMatch(text(x.render()),/未稅進位|原單差額|0\.6008/);
 x.button('儲存').props.onClick();await settle();
 assert.equal(x.calls[0].d.total,13951);assert.equal(x.calls[0].d.lines[0].subtotal,13951.3992);
});

test('a known invoice alias selects its canonical supplier without a second record',async()=>{
 const x=harness({manualEntry:true});x.setSuppliers([{id:'one',name:'甲茶行',aliases:['舊茶名','甲茶行有限公司'],supplier_category:'酒水'}],true);
 x.effects[1]();await settle();
 const input=()=>x.find(n=>n.props?.['aria-label']==='貨單供應商');
 input().props.onChange({target:{value:'舊茶名'}});
 assert.match(text(x.render()),/「舊茶名」為「甲茶行」的別名/);
 assert.equal(x.button('儲存並帶入'),undefined);
 input().props.onKeyDown({key:'Enter',nativeEvent:{isComposing:true},preventDefault(){}});
 assert.equal(input().props.value,'舊茶名');
 input().props.onKeyDown({key:'Enter',nativeEvent:{isComposing:false},preventDefault(){}});
 assert.equal(input().props.value,'甲茶行');
 assert.equal(x.find(n=>n.props?.['aria-label']==='編輯供應商分類').props.value,'酒水');
 assert.equal(x.created.length,0);
});
test('explicit supplier creation supports partial matches, cancellation and duplicate prevention',async()=>{
 const x=harness({manualEntry:true,confirm:()=>true});
 x.setSuppliers([{id:'one',name:'北方商行',aliases:['商行甲']}],true);x.effects[1]();await settle();
 const field=label=>x.find(n=>n.props?.['aria-label']===label);
 const change=(label,value)=>field(label).props.onChange({target:{value}});
 x.button('＋ 新增廠商').props.onClick();
 change('新廠商名稱','商行甲');
 assert.ok(x.button('北方商行'));assert.equal(field('新供應商分類'),undefined);
 x.button('取消').props.onClick();assert.equal(field('貨單供應商').props.value,'甲');
 change('貨單供應商','北方');
 x.button('＋ 新增廠商').props.onClick();
 assert.equal(field('新廠商名稱').props.value,'北方');
 assert.equal(x.button('儲存並帶入').props.disabled,true);
 change('新供應商分類','食材');
 x.button('儲存並帶入').props.onClick();await settle();
 assert.equal(x.created.length,1);assert.equal(x.created[0].category,'食材');
 assert.equal(field('貨單供應商').props.value,'北方');
 assert.equal(x.states[1].lines[0].product_name,'麵粉');
});
test('fee shortcut bills one fee and keeps it out of catalog purchases',async()=>{
 const x=harness({manualEntry:true});
 const invoice={...row,total:null,tax:0,lines:[{...row.lines[0],quantity:175,unit_price:28,subtotal:4900}]};
 x.states[0]=invoice;x.states[1]=h.reviewDraft(invoice);
 x.button('＋ 運費').props.onClick();
 x.find(n=>n.type==='input'&&n.props.placeholder==='輸入金額').props.onChange({target:{value:'150'}});
 assert.equal(h.reviewNet(x.states[1]),5050);
 x.button('儲存').props.onClick();await settle();
 const fee=x.calls[0].d.lines[1];
 assert.equal(fee.handling,'FREIGHT');assert.equal(fee.subtotal,150);
 assert.equal(x.calls[0].d.total,5050);assert.ok(!fee.create_ingredient);
});
test('release picker uses printed balance, recalculates and allows a correction without billing',async()=>{
 const x=harness({manualEntry:true});
 x.setRows([{...row,batch_id:'past',receipt_date:'2026-08-01',lines:[{...row.lines[0],handling:'CUSTODY_RELEASE',custody_remaining:42}]}]);
 x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onFocus({currentTarget:{select(){}}});await settle();
 x.find(n=>n.props?.className==='receipt-quick-option release-choice').props.onClick();
 const change=(name,value)=>x.find(n=>n.props?.['aria-label']==='第 1 筆 '+name).props.onChange({target:{value}});
 change('本次領回','1');assert.equal(x.states[1].lines[0].custody_remaining,'41');
 change('本次領回','43');assert.throws(()=>h.reviewPayload(row,x.states[1],false),/超過/);
 change('本次領回','2');change('單上寄庫餘量','39');
 x.button('儲存').props.onClick();await settle();
 // This earlier release intentionally shares the printed number. Confirm the new delivery.
 const warning=x.find(n=>n.type==='Pair').props.check;
 assert.equal(warning.matches[0].other.batch_id,'past');
 warning.decide('keep');await settle();
 const line=x.calls[0].d.lines[0];
 assert.equal(line.handling,'CUSTODY_RELEASE');assert.equal(line.subtotal,0);assert.equal(line.unit_price,null);assert.equal(line.custody_remaining,39);
});
test('live release selection uses only a matching vendor and can return to regular purchasing',()=>{
 const x=harness({manualEntry:true});
 const balance={id:'live',name:'麵粉',unit:'包',supplier:'甲',kind:'supplier',remaining:5};
 x.setCustody([{...balance,supplier:'乙',id:'wrong'},balance]);
 x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onChange({target:{value:'麵'}});
 x.find(n=>n.props?.className==='receipt-quick-option release-choice').props.onClick();
 assert.equal(x.states[1].lines[0].custody_reminder_id,'live');
 x.find(n=>n.props?.['aria-label']==='第 1 筆 處理方式').props.onChange();
 assert.equal(x.states[1].lines[0].custody_reminder_id,'');assert.equal(x.states[1].lines[0].handling,'NORMAL');
});
test('tax-inclusive entry saves net prices and shows gross again, including freight and discount',async()=>{
 const x=harness({manualEntry:true});
 x.setSuppliers([{id:'s',name:'甲'}],true);x.effects[1]();await settle();
 const base={...row,status:'UNCHECKED',tax:null,total:null};
 x.states[0]=base;x.states[1]=h.reviewDraft(base);
 const field=label=>x.find(n=>n.props?.['aria-label']===label);
 const change=(label,value)=>field(label).props.onChange({target:{value}});
 change('貨單計稅方式','INCLUDED5');
 assert.equal(field('第 1 筆 含稅單價').props.value,'52.5');
 change('第 1 筆 含稅單價','105');change('第 1 筆 數量','1');
 assert.equal(x.states[1].total,'105');assert.equal(x.states[1].tax,'5');
 assert.equal(field('貨單稅額').props.readOnly,true);
 x.button('＋ 運費').props.onClick();
 x.find(n=>n.props?.placeholder==='輸入金額').props.onChange({target:{value:'21'}});
 assert.equal(x.states[1].total,'126');assert.equal(x.states[1].tax,'6');
 x.button('＋ 折讓').props.onClick();
 change('整單折讓','21');
 const saved=h.reviewPayload(base,x.states[1],true);
 assert.equal(saved.total,105);assert.equal(saved.tax,5);assert.equal(saved.adjustment,-20);
 assert.equal(saved.receipt_entry_metadata.taxPolicy,'INCLUDED5');
 assert.equal(saved.lines[0].unit_price,100);assert.equal(saved.lines[1].subtotal,20);
 const loaded=h.reviewDraft({...base,...saved});
 assert.equal(h.receiptPriceField(loaded.lines[0],'unit_price',true),'105');
 assert.equal(h.reviewPayload(base,loaded,true).total,105);
});
test('included mode handles late selection, rounding, and changing quantity without taxing twice',()=>{
 const before=h.reviewDraft({...row,total:null,tax:null});
 const typed=h.changeReceiptPriceField(before,0,'unit_price','100');
 const draft=h.applyReceiptTax(h.chooseReceiptTaxPolicy(typed,'INCLUDED5'),typed);
 assert.equal(draft.total,'200');assert.equal(draft.tax,'10');
 assert.equal(draft.lines[0].unit_price,'95.2381');
 const bulk=h.applyReceiptTax(h.changeReceiptPriceField(draft,0,'quantity','1000'),draft);
 assert.equal(bulk.total,'100000');assert.equal(bulk.lines[0].subtotal,'95238.0952');
 assert.equal(h.receiptPriceField(bulk.lines[0],'subtotal',true),'100000');
});

function instantCatalog(history=true,conflict){
 const requests=[];
 let offline=false;
 const x=harness({manualEntry:true,catalogRpc:async(name,args)=>{
  requests.push({name,...args});
  if(offline)throw Error('NETWORK');
  if(conflict&&name==='create_purchase_catalog_item')return {error:{message:'DUPLICATE_CATALOG_ITEM',code:'23505'}};
  if(conflict)return {data:[{...requests[0].p_item,supplier_name:conflict,source_row:70,item_code:'CP-0070'}]};
  return {data:[{...args.p_item,source_row:70,item_code:'CP-0070',legacy_item_code:'internal-test',listed_price:null}]};
 }});
 x.states[16]=[];
 x.states[1].lines[0]={...x.states[1].lines[0],product_name:'',quantity:'',unit:'',unit_price:'',subtotal:''};
 if(history)x.states[8]={supplier:'甲',items:[{supplier:'甲',name:'測試蔬菜',unit:'斤',specification:'',price:83,date:'2026-12-01',category:'食材'}]};
 x.setMatching({ingredients:[{id:'linked',catalog_code:'CP-0070',name:'測試蔬菜',unit:'台斤',category:'食材',aliases:[]}],bindings:[]});
 x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onChange({target:{value:'測試蔬菜'}});
 return {x,requests,offline:value=>offline=value};
}
test('history registers CP immediately, retains price in draft only and links the master',async()=>{
 const {x,requests}=instantCatalog();
 const button=x.button('＋ 補編碼並加入價格表');
 assert.ok(button);
 const pending=button.props.onClick();await button.props.onClick();await pending;
 assert.equal(requests.length,1);assert.equal(requests[0].name,'create_purchase_catalog_item');
 assert.deepEqual({...requests[0].p_item},{supplier_name:'甲',item_name:'測試蔬菜',purchase_unit:'台斤',category:'食材',specification:''});
 const line=x.states[1].lines[0];
 assert.equal(line.ingredient_code,'CP-0070');assert.equal(line.ingredient_id,'linked');
 assert.equal(line.unit_price,'83');assert.equal(line.create_ingredient,false);
 assert.ok(text(x.render()).includes('已加入食材價格表'));assert.equal(x.calls.length,0);
 x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onFocus({currentTarget:{select(){}}});
 assert.equal(x.find(n=>n.props?.className==='receipt-create-option'),undefined);
});
test('brand new catalog item waits for unit and uses the same request after network failure',async()=>{
 const {x,requests,offline}=instantCatalog(false);
 const add=()=>x.button('＋ 新增並編碼「測試蔬菜」');
 assert.equal(add().props.disabled,false);
 assert.equal(x.find(n=>n.props?.ariaLabel==='新品進貨單位'),undefined);
 add().props.onClick();
 assert.equal(requests.length,0);
 assert.equal(add(),undefined);
 const right=x.find(n=>n.props?.ariaLabel==='第 1 筆 單位');
 offline(true);right.props.onChange('台斤');await right.props.onCommit('台斤');
 assert.equal(requests[0].p_item.purchase_unit,'台斤');
 assert.equal(x.states[1].lines[0].product_name,'測試蔬菜');
 assert.match(text(x.render()),/尚未確認編碼結果/);
 offline(false);x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onFocus({currentTarget:{select(){}}});
 await add().props.onClick();
 assert.equal(requests[0].p_request_id,requests[1].p_request_id);
 assert.equal(x.states[1].lines[0].ingredient_code,'CP-0070');
 assert.equal(x.states[1].lines[0].unit_price,'');
});
test('only the confirmed right-hand unit registers the requested new item',async()=>{
 const {x,requests}=instantCatalog(false);
 const right=()=>x.find(n=>n.props?.ariaLabel==='第 1 筆 單位');
 assert.equal(right().props.onCommit,undefined);
 x.button('＋ 新增並編碼「測試蔬菜」').props.onClick();
 assert.ok(x.button('取消新增'));
 const unit=right();unit.props.onChange('台斤');await unit.props.onCommit('台斤');
 assert.equal(requests.length,1);
 assert.equal(x.states[1].lines[0].ingredient_code,'CP-0070');
 assert.equal(x.states[1].lines[0].unit,'台斤');
 assert.equal(right().props.onCommit,undefined);
});
test('cancelling or changing the name disarms automatic registration',()=>{
 for(const cancel of [true,false]){
  const {x,requests}=instantCatalog(false);
  x.button('＋ 新增並編碼「測試蔬菜」').props.onClick();
  if(cancel)x.button('取消新增').props.onClick();
  else x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onChange({target:{value:'另一項'}});
  const right=x.find(n=>n.props?.ariaLabel==='第 1 筆 單位');
  assert.equal(right.props.onCommit,undefined);right.props.onChange('包');assert.equal(requests.length,0);
 }
});

test('CP conflict refresh uses a unique matching supplier and never binds another supplier',async()=>{
 for(const supplier of ['甲','乙']){
  const {x,requests}=instantCatalog(true,supplier);
  await x.button('＋ 補編碼並加入價格表').props.onClick();
  assert.deepEqual(requests.map(r=>r.name),['create_purchase_catalog_item','get_purchase_catalog_baseline']);
  if(supplier==='甲')assert.equal(x.states[1].lines[0].ingredient_code,'CP-0070');
  else {assert.notEqual(x.states[1].lines[0].ingredient_code,'CP-0070');assert.match(text(x.render()),/核對供應商/);}
 }
});

test('bulk percentage on inclusive prices skips freight and survives save, reload and reapplication',()=>{
 const base={...row,tax:null,total:null,receipt_entry_metadata:{taxPolicy:'INCLUDED5'},lines:[]};
 const draft=h.reviewDraft(base);
 for(const [i,price] of [1100,2600,250].entries()){
  draft.lines.push({...row.lines[0],row_key:'item-'+i,quantity:['4','2','1'][i],handling:i===2?'FREIGHT':'NORMAL',unit_price:'',subtotal:''});
  Object.assign(draft,h.changeReceiptPriceField(draft,i,'unit_price',String(price)));
 }
 const after=h.applyReceiptTax(h.distributeReceiptDiscount(draft,'PERCENT','30',true),draft);
 const saved=h.reviewPayload(base,after,true);
 assert.deepEqual([saved.total,saved.tax],[6970,332]);
 assert.deepEqual(after.lines.map(l=>Math.round(h.discountDisplay(l,true).price)),[770,1820,250]);
 assert.equal(saved.lines[2].discount,null);
 const loaded=h.reviewDraft({...base,...saved});
 const repeated=h.distributeReceiptDiscount(loaded,'PERCENT','30',true);
 assert.deepEqual(repeated.lines.map(l=>l.subtotal),after.lines.map(l=>l.subtotal));
 assert.deepEqual(h.reviewPayload(base,repeated,false).lines.map(l=>l.unit_price),saved.lines.map(l=>l.unit_price));
});

test('one cash deduction is shared by value and never deducted again on reload',()=>{
 const base={...row,total:null,tax:0,lines:[1,2,3].map(i=>({...row.lines[0],row_key:String(i),quantity:1,unit_price:i*100,subtotal:i*100}))};
 const draft=h.reviewDraft(base);
 const after=h.distributeReceiptDiscount(draft,'AMOUNT','100',true);
 const saved=h.reviewPayload(base,after,false);
 assert.equal(saved.total,500);
 assert.deepEqual(saved.lines.map(l=>l.discount.value),[16.6667,33.3333,50]);
 assert.equal(h.reviewPayload(base,h.reviewDraft({...base,...saved}),false).total,500);
 assert.throws(()=>h.distributeReceiptDiscount(draft,'AMOUNT','601',true));
 assert.throws(()=>h.distributeReceiptDiscount(draft,'PERCENT','101',true));
});

test('receipt quick pick by former name uses original price without reapplying the prior discount',()=>{
 const x=harness({manualEntry:true});
 const item={source_row:7,supplier_name:'甲',item_name:'原始名稱',display_name:'新名稱',catalog_aliases:[{name:'舊名稱'}],item_code:'CP-0007',purchase_unit:'瓶',specification:'',listed_price:770,category:'酒水',purchase_history:[{price:770,base:1100,date:'2026-11-09',live:true}]};
 x.states[16]=[item];x.states[1].lines=[];
 x.button('＋ 輸入下一項').props.onClick();
 const field=label=>x.find(n=>n.props?.['aria-label']==='第 1 筆 '+label);
 field('品名').props.onChange({target:{value:'舊名稱'}});
 const choice=x.find(n=>n.props?.className==='receipt-quick-option');
 assert.match(text(choice),/新名稱.*1100／瓶/);
 choice.props.onClick();
 assert.equal(field('未稅單價').props.value,'1100');
 assert.equal(x.states[1].lines[0].discountValue,undefined);
 assert.doesNotMatch(text(x.render()),/上次原價/);
 field('未稅單價').props.onChange({target:{value:'1200'}});
 assert.match(text(x.render()),/上次原價 NT\$ 1,100/);
 assert.equal(item.listed_price,770);
});

test('late quote respects manual changes and leaves price-only cost consumers intact',()=>{
 const draft=h.reviewDraft(row);
 const line={...draft.lines[0],pendingQuote:{row:1,supplier:draft.supplier},ingredient_code:'CP-0001',unit_price:'',subtotal:'',unit:'瓶'};
 const choice={source_row:1,item_code:'CP-0001',purchase_unit:'瓶',specification:'',listed_price:770,purchase_history:[{base:1100,price:770,live:true,date:'2026-10-05'}]};
 const resolve=patch=>history.resolvePendingQuotes({...draft,lines:[{...line,...patch}]},[choice]).lines[0];
 assert.equal(resolve({}).unit_price,'1100');
 assert.equal(resolve({}).subtotal,'2200');
 assert.equal(resolve({unit_price:'975'}).unit_price,'975');
 assert.equal(resolve({ingredient_code:'CP-0002'}).unit_price,'');
 assert.equal(resolve({unit:'箱'}).unit_price,'');
 assert.equal(history.catalogOriginalPrice({...choice,listed_purchase_date:'2026-12-01'}),770);
 const saved={...row,lines:[{...row.lines[0],discount:{kind:'PERCENT',value:30,base_price:1100},unit_price:770,subtotal:1540}]};
 assert.equal(history.supplierItems([saved],'','other',true)[0].price,1100);
 assert.equal(history.supplierItems([saved],'','other')[0].price,770);
});

test('shared product cannot preempt the CP catalog and old titles resolve to the new name and original quote',()=>{
 for(const manualEntry of [true,false]){
  const x=harness({manualEntry});
  x.states[14]={store:'store',rows:[{id:'shared',name:'測試品舊稱',product_code:'BH-1234',base_unit:'桶'}]};
  x.states[16]=undefined;
  x.states[1].lines[0]={...x.states[1].lines[0],unit_price:'',subtotal:'',unit:'桶'};
  x.find(n=>n.props?.['aria-label']==='第 1 筆 品名').props.onChange({target:{value:'測試品舊稱'}});
  const picker=()=>x.find(n=>n.props?.['aria-label']==='品項快選');
  assert.match(text(picker()),/核對 CP/);
  assert.doesNotMatch(text(picker()),/BH-|新增/);
  x.states[16]=[{source_row:1,item_name:'原名',display_name:'測試新品名',item_code:'CP-9000',supplier_name:'甲',purchase_unit:'桶',specification:'',category:'食材',listed_price:70,purchase_history:[{date:'2026-01-01',price:70,base:100,live:true}],catalog_aliases:[{name:'測試品舊稱'}]}];
  assert.doesNotMatch(text(picker()),/BH-|新增/);
  const options=nodes(picker()).filter(n=>n.props?.className==='receipt-quick-option');
  assert.equal(options.length,1);options[0].props.onClick();
  const line=x.states[1].lines[0];
  assert.deepEqual([line.ingredient_code,line.product_name,line.unit_price],['CP-9000','測試新品名','100']);
 }
});

test('replacement photo cannot start a second batch from either action',()=>{
 const x=harness({manualEntry:true,onNavigate:()=>{}});
 x.states[0]={...row,documents:[{id:'page',path:'org/batch/retake-abc',retaken_at:'2026-12-23T00:00:00Z'}]};
 assert.equal(x.button('同照片新增貨單'),undefined);
 assert.equal(x.button('儲存・同照再建'),undefined);
 assert.ok(x.button('儲存'));
});

test('number takes priority, with same supplier/date/total as a separate warning, never own or removed',()=>{
 const input={header:{supplier_name:'甲',receipt_date:'2026-09-01',document_number:'Ａ 01'},total:105};
 const rows=[row,{...row,batch_id:'b',document_number:'other'},{...row,batch_id:'c',document_number:'a01',receipt_date:'2026-09-08',total:300},
  {...row,batch_id:'d',record_state:'REMOVED'},{...row,batch_id:'e',supplier_name:'乙'},{...row,batch_id:'f',receipt_date:'2026-09-02'}];
 assert.deepEqual(h.receiptDuplicateMatches('a',input,rows).map(m=>[m.other.batch_id,m.sameNumber]),[['c',true],['b',false]]);
 assert.equal(h.receiptDuplicateMatches('a',{header:{supplier_name:'甲',document_number:'',receipt_date:null},total:null},rows).length,0);
});
for(const decision of ['keep','exclude','cancel']){
 test('compare before write, '+decision,async()=>{
  const removed=[];
  const x=harness({manualEntry:true,confirm:()=>true,removeDuplicateReceipt:async(...args)=>removed.push(args)});
  x.setRows([row,{...row,batch_id:'original',review_completed:true}]);
  x.button('儲存').props.onClick();await settle();
  assert.equal(x.calls.length,0);
  const compare=x.find(n=>n.type==='Pair').props.check;
  assert.equal(compare.matches[0].other.batch_id,'original');
  compare.decide(decision);await settle();
  assert.equal(x.calls.length,decision==='keep'?1:0);
  assert.equal(removed.length,decision==='exclude'?1:0);
  if(removed.length)assert.equal(removed[0][1],'a');
 });
}

test('multiple mounted receipts reuse one directory and one price read',async()=>{
 const entryCache=new ReceiptEntryCache();
 let total=0;
 const original=entryCache.read.bind(entryCache);
 entryCache.read=(key,loader,...args)=>original(key,async signal=>{
  if(key==='prices'){total++;return []}
  if(key==='suppliers'){total++;return {suppliers:[{name:'甲',id:'a'}]}}
  return loader(signal)
 },...args);
 for(let i=0;i<94;i++){
  const x=harness({entryCache,manualEntry:true,batchId:'batch'+i});
  const done=x.effects[0](),s=x.effects[1]();
  x.effects[2]();await settle();x.render();done();s();
 }
 assert.equal(total,2);
});
