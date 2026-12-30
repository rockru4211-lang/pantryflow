import test from 'node:test';
import assert from 'node:assert/strict';
import {nextReceiptMonth,reserveLabel} from '../lib/receipt-reserve.ts';
import {reviewDraft,reviewPayload} from '../lib/receipt-review.ts';
import {filterReceiptAccounts} from '../lib/receipt-accounting.ts';
import {sheetRowInDateRange} from '../lib/operations-sheet.ts';
test('December reserve is counted once in January and retains its paper date',()=>{
 const month=nextReceiptMonth('2026-12-31');
 assert.equal(month,'2027-01');
 assert.equal(reserveLabel(month),'1 月預備貨');
 assert.equal(nextReceiptMonth('2028-02-29'),'2028-03');
 const a={batch_id:'a',record_state:'LIVE',supplier_name:'甲',receipt_date:'2026-12-30',reserve_month:month,lines:[],note:'',adjustment_note:''};
 for(const [from,to,count] of [['2026-12-01','2026-12-31',0],['2027-01-01','2027-01-31',1]]){
  assert.equal(filterReceiptAccounts([a],[],{from,to,query:'',supplier:'ALL',category:'ALL'}).length,count);
  assert.equal(sheetRowInDateRange({values:{date:a.receipt_date},meta:{reserveMonth:month}},{from,to}),!!count);
 }
 const d=reviewDraft(a);
 assert.equal(d.date,a.receipt_date);
 for(const value of [month,'2027-02','']){
  const p=reviewPayload(a,{...d,reserveMonth:value},false);
  assert.equal(p.reserve_month,value||null);
  assert.equal(p.header.receipt_date,a.receipt_date);
 }
});
