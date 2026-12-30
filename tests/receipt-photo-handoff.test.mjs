import {test} from 'node:test';
import assert from 'node:assert/strict';
import {visibleWork} from '../lib/workflow-rules.ts';
import {showNotification} from '../lib/notification-preferences.ts';
import {photoRetakeInstructions,receiptPhotoIssues,receiptRetakeEntries} from '../lib/receipt-photo-quality.ts';

test('only explicit physical defects on supplied photos request retakes',()=>{
 assert.deepEqual(receiptPhotoIssues([
  {page:1,reason:'BLUR',confidence:.99},{page:2,reason:'GLARE',confidence:.95},
  {page:3,reason:'MISSING_PRICE',confidence:1},{page:4,reason:'OCR_FAILED',confidence:1},
  {page:5,reason:'CROPPED',confidence:.6},{page:99,reason:'CROPPED',confidence:1},
  {page:1,reason:'BLUR',confidence:.99},null,
 ],[1,2,3,4,5]),[{page:1,reason:'BLUR'},{page:2,reason:'GLARE'}]);
});
test('missing quality metadata and malformed provider responses never demand retakes',()=>{
 for(const value of [undefined,null,'bad json',{},[{page:'1',reason:'BLUR',confidence:1}],[{page:1,reason:'toString',confidence:1}],[{page:1,reason:'GLARE',confidence:'1'}]])assert.deepEqual(receiptPhotoIssues(value,[1]),[]);
});
test('PDFs and unavailable pages are excluded by the caller-supplied source list',()=>{
 assert.deepEqual(receiptPhotoIssues([{page:1,reason:'CROPPED',confidence:.95}],[]),[]);
});

test('missing document data is a manual retake reason, never an automatic OCR request',()=>{
 assert.match(photoRetakeInstructions.INCOMPLETE,/資料不全/);
 assert.deepEqual(receiptPhotoIssues([{page:1,reason:'INCOMPLETE',confidence:1}],[1]),[]);
});

test('actual staff and supervisor receipt routes expose upload, gallery and retakes, including stale detail links',async()=>{
 const React=(await import('react')).default;
 const {renderToStaticMarkup}=await import('react-dom/server');
 const {createServer}=await import('vite');
 const {fileURLToPath}=await import('node:url');
 const root=fileURLToPath(new URL('..',import.meta.url));
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://qckwzwyeqpuqogbydvvl.supabase.co';
 process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='ci-placeholder-publishable-key';
 const vite=await createServer({appType:'custom',configFile:false,root,resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false}});
 try{
  const {default:Entry}=await vite.ssrLoadModule('/app/pilot/receiving-workspace.tsx');
  for(const role of ['STAFF','SUPERVISOR'])for(const initialPage of ['list','upload','status','review','published']){
   const html=renderToStaticMarkup(React.createElement(Entry,{storeId:'store',organizationId:'org',userId:'user',role,businessType:'SINGLE_RESTAURANT',initialPage,initialBatchId:'old-receipt',onBack:()=>{}}));
   assert.match(html,/拍攝貨單/);assert.match(html,/選擇照片/);assert.match(html,/capture="environment"/);assert.doesNotMatch(html,/需要重拍/);assert.match(html,/預備貨/);
   assert.match(html,/貨單上傳.*貨單紀錄/);
   assert.doesNotMatch(html,/核對收貨|確認收貨|AI 識別中|單價|開始核對/);
  }
 }finally{await vite.close();}
});


test('pending retakes group by receipt, remain visible in notifications across months, and disappear when the open tasks are gone',()=>{
 const page={batch_id:'receipt-a',batch_number:'RC-A',page:1,reason:'BLUR',created_at:'2026-10-30T07:00:00Z'};
 const tasks=[{...page,id:'1'},{...page,id:'2',page:2,reason:'GLARE'},{...page,id:'3',batch_id:'receipt-b',batch_number:'RC-B'}];
 const entries=receiptRetakeEntries(tasks);
 assert.equal(entries.length,2);
 assert.equal(entries[0].id,'receipt-a');
 assert.equal(entries[0].page,'retake');
 assert.match(entries[0].copy,/RC-A・2 張照片・照片模糊・反光/);
 assert.equal(visibleWork(entries,'notifications','2026-11','all','').length,2);
 assert.equal(showNotification(entries[0],{bulletins:false,completed:false}),true);
 assert.deepEqual(receiptRetakeEntries(tasks.slice(2)).map(entry=>entry.id),['receipt-b']);
});
