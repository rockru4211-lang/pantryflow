import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeInventoryPrices,findInventoryItems,linkPrice,linkedCost} from '../lib/inventory-links.ts';
const item={item_code:'CP-0001',item_name:'原味奶油',source_row:1,purchase_unit:'塊',listed_price:90,cost_amount:300,cost_unit:'克',supplier_name:'供應甲',legacy_item_code:'F123'};
test('only active CP products are offered, with alias and normalized multiword lookup',()=>{
 const data={items:[item,{...item,item_code:'F123'},{...item,archived:true},{...item,item_code:'CP-0002',source_row:2,catalog_aliases:[{name:'別名'}]}],peers:[{name:'奶油',spec:'300g',source:2}]};
 const search=q=>findInventoryItems(data,q,'奶油','300g','','F123');
 assert.deepEqual(search('供應 奶油').map(r=>r.item.source_row),[2,1]);
 assert.equal(search('別名')[0].recommended,true);
 assert.equal(search('ｃｐ-0001').length,1);
 assert.equal(search('F123').length,0);
 assert.equal(findInventoryItems(data,'','奶油','500g','','F123')[0].recommended,false);
});
test('conversion respects packaging and does not guess unavailable prices',()=>{
 assert.equal(linkPrice(item,'塊'),90);
 assert.equal(linkPrice(item,'g'),0.3);
 assert.equal(linkPrice(item,'斤'),180);
 assert.equal(linkPrice(item,'ml'),null);
 assert.equal(linkPrice({...item,listed_price:null},'塊'),null);
});
test('fast link saves preserve loaded prices only for unchanged purchase units and codes',()=>{
 const compact={...item,listed_price:null};
 assert.equal(mergeInventoryPrices([compact],[item])[0].listed_price,90);
 for(const change of [{purchase_unit:'箱'},{specification:'1kg'},{item_code:'CP-0010'}])
  assert.equal(mergeInventoryPrices([{...compact,...change}],[item])[0].listed_price,null);
});

test('linked pricing converts quantities, distinguishes missing from free, and clears stale evidence',()=>{
 const row={price:'',quantity:'125',unit:'g',price_pending:'conversion',price_batch_id:'old'};
 const priced=linkedCost(row,item,false);
 assert.equal(priced.price,'0.3');
 assert.equal(priced.amount,'37.5');
 assert.equal(priced.price_batch_id,'');
 assert.equal(priced.price_pending,'');
 assert.equal(linkedCost(row,{...item,listed_price:0},false).amount,'0');
 assert.equal(linkedCost(row,{...item,listed_price:null},false),row);
 assert.equal(linkedCost(row,{...item,archived:true},false),row);
 assert.equal(linkedCost({...row,unit:'瓶'},item,false).amount,'');
});
test('pack lookup preserves secondary code and newest unit quote',()=>{
 const a={...item,pack_code:item.item_code,pack_parent:1,pack_count:12,pack_unit:'瓶',purchase_unit:'箱',listed_price:1200,listed_purchase_date:'2026-09-01'};
 const b={...a,item_code:'CP-0002',source_row:2,pack_count:6,purchase_unit:'組',listed_price:660,listed_purchase_date:'2026-10-01'};
 for(const q of ['','CP-0002','CP-0001']){
  const rows=findInventoryItems({peers:[],items:[a,b]},q,'','','','');
  assert.equal(rows.length,1);assert.equal(linkPrice(rows[0].item,'瓶'),110);
 }
});
test('exclude uncounted catalog products from pairing while retaining them in the full price list',()=>{
 const items=[{...item,count_rule:{included:false}},{...item,item_code:'CP-0002',source_row:2,count_rule:{included:true}}];
 const rows=findInventoryItems({items,peers:[]},'','','','','');
 assert.deepEqual(rows.map(x=>x.item.source_row),[2]);
 assert.equal(items.length,2);
});
