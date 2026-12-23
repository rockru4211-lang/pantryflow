import * as categories from '../lib/receipt-categories.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as inbox from '../lib/receipt-supplier-inbox.ts';
import {receiptDocumentTypes} from '../lib/receipt-review.ts';
const row=(id,name='大永行銷有限公司',supplierId='dayong')=>({batch_id:id,batch_number:`RC-${id}`,supplier_name:name,raw_supplier_name:name,supplier_id:supplierId,receipt_date:'2026-09-09',uploaded_at:'2026-09-09T03:00:00Z',work_date:'2026-09-09',state:'NEEDS_REVIEW',run_status:'SUCCEEDED',page_count:2,stored_page_count:2,line_count:2});
test('canonical identity combines confirmed OCR aliases and counts distinct receipts, not pages or lines',()=>{
 const rows=[row('1'),{...row('2'),raw_supplier_name:'太永行銷有限公司'},row('1')];
 const groups=inbox.groupSupplierInbox(rows,'2026-09');assert.equal(groups.length,1);assert.equal(groups[0].rows.length,2);assert.equal(groups[0].name,'大永行銷有限公司');
 assert.equal(inbox.groupSupplierInbox(rows,'2026-09','太永')[0].rows.length,2);
});
test('similar but unconfirmed suppliers stay separate, repeated unknown names are one exception',()=>{
 const rows=[row('1'),row('2','新廠商',null),row('3',' 新 廠商 ',null),row('4','太永行銷有限公司',null)];
 assert.equal(inbox.groupSupplierInbox(rows,'2026-09').length,3);
 const names=inbox.unresolvedSupplierNames([...rows,row('2','新廠商',null)]);assert.equal(names.length,2);assert.equal(names[0].count,2);
 const known=[{name:'大永行銷有限公司'},{name:'大永企業有限公司'}];assert.deepEqual(inbox.suggestInboxSuppliers('太永行銷有限公司',known),[known[0]]);
 assert.equal(rows[3].supplier_id,null);
});
test('month filtering handles ROC dates and Taipei upload date fallback without cross-month counts',()=>{
 const rows=[row('1'),{...row('2'),receipt_date:'115/08/31'},{...row('3'),receipt_date:'',uploaded_at:'2026-08-31T16:01:00Z'},{...row('4'),receipt_date:'2026-02-30',uploaded_at:'2026-08-30T00:00:00Z'}];
 assert.equal(inbox.groupSupplierInbox(rows,'2026-09')[0].rows.length,2);
 assert.equal(inbox.groupSupplierInbox(rows,'2026-08')[0].rows.length,2);
 assert.equal(inbox.inboxMonth({...row('5'),receipt_date:'',uploaded_at:'invalid'}),'');
});
test('pending OCR is not a supplier task and OCR completion never means financial review is complete',()=>{
 const waiting={...row('1','',null),run_status:null,state:'PROCESSING'};assert.equal(inbox.unresolvedSupplierNames([waiting]).length,0);
 assert.equal(inbox.inboxRecognitionLabel(waiting),'排隊中');assert.equal(inbox.inboxRecognitionLabel(row('2')),'辨識完成');
 assert.equal(inbox.inboxRecognitionLabel({...row('3'),state:'OCR_FAILED'}),'辨識失敗');
});
test('typed exact names and aliases reuse one identity without approximate automatic matching',()=>{
 const known=[{id:'a',name:'雄晟鮮食企業股份有限公司',aliases:['雄晟']},{id:'b',name:'另一公司'}];
 assert.equal(inbox.exactInboxSupplier(' 雄晟 鮮食企業股份有限公司 ',known)?.id,'a');
 assert.equal(inbox.exactInboxSupplier('雄晟',known)?.id,'a');
 assert.equal(inbox.exactInboxSupplier('雄景鮮食企業股份有限公司',known),undefined);
 assert.equal(inbox.exactInboxSupplier('雄晟',[...known,{id:'c',name:'雄晟'}]),undefined);
});
test('queue, running and quota waits stay distinct and show the Taipei retry time',()=>{
 const q={...row('q'),state:'PROCESSING',job_status:'QUEUED',run_status:'FAILED',ocr_wait_reason:'DAILY_QUOTA',retry_at:'2026-09-29T07:00:10Z'};
 assert.equal(inbox.inboxRecognitionLabel(q),'等待每日額度恢復');
 assert.match(inbox.inboxWaitingNotice([q]),/今日辨識額度已用完.*1 張.*15:00.*不必重新上傳/);
 assert.equal(inbox.inboxRecognitionLabel({...q,job_status:'RUNNING'}),'辨識中');
 assert.equal(inbox.inboxRecognitionLabel({...q,ocr_wait_reason:null}),'排隊中');
 assert.equal(inbox.inboxWaitingNotice([{...q,job_status:'SUCCEEDED'}]),'');
});
const source=readFileSync(new URL('../app/pilot/receipt-supplier-inbox.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('inbox.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const component=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ReceiptSupplierInbox');
const scope={WorkMonthPicker:"WorkMonthPicker",...categories,receiptDocumentTypes,editableReceiptDate:v=>v||'',React,exports:{},...React,...inbox,taipeiMonth:()=> '2026-09',Search:()=>null,Download:()=>null,useOperation:()=>({busy:false,error:'',setError(){},run(){}})};
runInNewContext(ts.transpileModule(component.getText(ast),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText,scope);
const render=(props={})=>renderToStaticMarkup(React.createElement(scope.exports.default,{rows:[row('1'),{...row('2'),raw_supplier_name:'太永行銷有限公司'},row('3','元寶','yuanbao')],loading:false,error:'',busy:false,onRefresh(){},onOpen(){},onDetails(){},onDownload(){},onUpload(){},...props}));
test('archive contains original receipts, view and download only',()=>{
 const html=render();assert.match(html,/共 3 張貨單/);assert.equal((html.match(/>查看原單</g)||[]).length,3);assert.equal((html.match(/aria-label="下載/g)||[]).length,3);
 for(const unwanted of ['查看明細','辨識狀態','<img','儲存名稱對應','全部狀態','重複貨單','解除排除','比對貨單'])assert.ok(!html.includes(unwanted),unwanted);
});
test('archive failure does not expose stale rows and legacy OCR failures remain accessible without retry prompts',()=>{
 const archived=render({rows:[{...row('1'),state:'OCR_FAILED'}]});
 assert.match(archived,/查看原單/);
 assert.match(archived,/下載/);
 assert.doesNotMatch(archived,/辨識|重試/);
 const html=render({error:'無法讀取'});assert.match(html,/無法讀取/);assert.doesNotMatch(html,/大永行銷有限公司/);
});

test('archive groups one supplier once, dates newest first, unknown names last',()=>{
 const html=render({rows:[{...row('old'),receipt_date:'2026-09-01'},row('unknown','未提供',null),{...row('new'),receipt_date:'2026-09-29'},row('other','元寶','yuanbao')]});
 assert.equal((html.match(/<span>大永行銷有限公司<\/span>/g)||[]).length,1);
 assert.ok(html.indexOf('2026-09-29')<html.indexOf('2026-09-01'));
 assert.ok(html.indexOf('aria-label="供應商待補"')>html.indexOf('aria-label="元寶"'));
 assert.doesNotMatch(html,/<details/);
});

test('archive read errors offer a retry action and disable it while reading',()=>{
 assert.match(render({error:'讀取逾時'}),/>重新讀取貨單</);
 assert.match(render({error:'讀取逾時',loading:true}),/disabled="">重新讀取中…</);
});

test('waiting receipts expose manual intake and quota status without reuploading',()=>{
 const html=render({rows:[{...row('q'),state:'PROCESSING',job_status:'QUEUED',ocr_wait_reason:'DAILY_QUOTA',run_status:null,line_count:0}]});
 assert.doesNotMatch(html,/等待每日額度恢復/);assert.match(html,/開始建檔/);
 const manual=render({rows:[{...row('m'),state:'NEEDS_REVIEW',last_error:'MANUAL_REVIEW'}]});
 assert.match(manual,/待建檔/);assert.doesNotMatch(manual,/>重試</);
});

test('archive only shows entry need, preserving existing details regardless of prices or finance',()=>{
 const html=render({rows:[{...row('1'),line_count:0},row('2')],progress:{'1':{hasDetails:false,missingPrices:1,missingDetails:true},'2':{hasDetails:true,reviewCompleted:false,missingPrices:1}}});
 assert.match(html,/建檔狀態/);assert.match(html,/>待建檔</);assert.match(html,/>已有明細</);assert.match(html,/>開始建檔</);assert.match(html,/>查看／修改</);
 assert.doesNotMatch(html,/核對進度|對帳進度|品項價格已填|未送對帳|待補價格|待補資料/);
 assert.equal(inbox.inboxHasDetails({...row('1'),line_count:1},{hasDetails:false}),false);
 assert.equal(inbox.inboxHasDetails({...row('1'),line_count:1}),true);
 assert.equal(inbox.inboxHasDetails({...row('1'),line_count:0}),false);
});
test('manual saved details suppress stale recognition labels and pending suppliers sort first',()=>{
 const html=render({rows:[{...row('1'),state:'OCR_FAILED',last_error:'MANUAL_REVIEW'}, {...row('2','未提供',null),line_count:0}],progress:{'1':{hasDetails:true,saved:true,missingDetails:false,missingPrices:0}}});
 assert.match(html,/已有明細/);assert.doesNotMatch(html,/人工建檔中|等待辨識|已送對帳/);
 assert.ok(html.indexOf('aria-label="供應商待補"')<html.indexOf('aria-label="大永行銷有限公司"'));
});

test('retakes remain one batch, pending wins over older photos, completed entries only edit',()=>{
 const photo={...row('retake'),line_count:0,retaken_at:'2026-09-10T00:00:00Z'};
 const latest=render({rows:[photo,photo]});
 assert.equal((latest.match(/>已重拍</g)||[]).length,1);
 assert.match(latest,/>開始建檔</);
 const waiting=render({rows:[{...photo,retake_pending:true}]});
 assert.match(waiting,/>待重拍</);
 assert.match(waiting,/disabled="">等待補拍</);
 assert.doesNotMatch(waiting,/>已重拍<|>開始建檔</);
 const complete=render({rows:[photo],progress:{retake:{reviewCompleted:true}}});
 assert.match(complete,/>已建檔</);
 assert.match(complete,/>查看／修改</);
 assert.doesNotMatch(complete,/>開始建檔</);
});

test('replacement index preserves latest upload time and open requests take priority',()=>{
 const photos=['2026-12-23','2026-12-16'].map(uploaded=>({path:'org/b/retake-123',uploaded}));
 const index=inbox.indexReceiptRetakes([...photos,{path:'org/c/original',uploaded:'2026-12-25'}],[{batch_id:'b'}]);
 assert.equal(index.size,1);
 assert.deepEqual(index.get('b'),{retaken_at:'2026-12-23',retake_pending:true});
});
