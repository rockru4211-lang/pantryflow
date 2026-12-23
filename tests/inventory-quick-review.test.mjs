import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingProducts,reviewOptions,suggest} from '../lib/inventory-quick-review.ts';
const row={product_id:'p',name:'奶油',unit:'包',supplier:'甲',specification:'500g',zone:'冷藏'};
const item={item_code:'CP-0001',source_row:1,item_name:'奶油',purchase_unit:'包',supplier_name:'甲',specification:'500g',listed_price:20};
const list={catalog:[row,{...row,zone:'備料'}],names:[]};
const pending={items:[item],links:{},peers:[],editable:true};
const done={...pending,links:{p:{source:1,revision:1}}};
test('completion remains per store across reloads and both finish orders',()=>{
 for(const first of ['Gras','BeApe']){
  const other=first==='Gras'?'BeApe':'Gras';
  const stores={Gras:pending,BeApe:pending};
  stores[first]=done;
  assert.equal(pendingProducts(list,structuredClone(stores[first])).length,0);
  assert.equal(pendingProducts(list,stores[other]).length,1);
  stores[other]=done;
  assert.equal(pendingProducts(list,stores[other]).length,0);
 }
});
test('full active catalog only, one product across zones, no false completion on partial save',()=>{
 const catalog=[...list.catalog,...['next','removed','disabled','skip','known'].map(product_id=>({...row,product_id,is_removed:product_id==='removed',product_is_active:product_id!=='disabled'}))];
 const data={...done,excluded:['skip']};
 const names=[{product_id:'known',catalog_name:'起司',code:'CP-0131'}];
 assert.deepEqual(pendingProducts({catalog,names},data).map(r=>r.product_id),['next']);
 assert.equal(pendingProducts(list,pending)[0].zone,'冷藏、備料');
 assert.equal(pendingProducts(list,{...done,items:[{...item,archived:true}]}).length,1);
});
test('avoid selecting peers, conflicts or conversion issues as exact',()=>{
 const review=(r,d=pending)=>suggest(r,reviewOptions(d),d).status;
 assert.equal(review(row),'完全符合');
 assert.equal(review({...row,unit:'瓶'}),'單位異常');
 assert.equal(review({...row,name:'鮮奶油'},{...pending,peers:[{name:'鮮奶油',spec:'500g',source:1}]}),'另一店已配對');
 assert.equal(review(row,{...pending,items:[item,{...item,item_code:'CP-0002',source_row:2}]}),'多筆候選');
});
