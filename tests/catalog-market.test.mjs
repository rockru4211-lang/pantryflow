import test from 'node:test';
import assert from 'node:assert/strict';
import {average,marketRows,modeFor,monday} from '../lib/catalog-market.ts';
import {catalogChanges} from '../lib/catalog-price-history.ts';
const point=(date,price,quantity,store='A')=>({date,price,quantity,store,supplier:'甲',live:true});
const item=history=>({item_code:'CP-0001',item_name:'時蔬',category:'食材',purchase_unit:'斤',specification:'',supplier_name:'甲',purchase_history:history});
const rows=(history,store='')=>marketRows([item(history)],'2026-12-16',4,store,'','desc');
test('Monday boundaries, actual amount weighting, partial and missing weeks',()=>{
 assert.equal(monday('2027-01-03'),'2026-12-28');
 assert.equal(average([point('2026-12-14',30,1),{...point('2026-12-16',20,3),amount:62}]),23);
 const history=[point('2026-12-13',100,2),point('2026-12-14',100,1),point('2026-12-15',140,3,'B'),point('2026-12-17',1000,2),point('2026-11-27',33)];
 const [r]=rows(history);
 assert.deepEqual(r.series.map(i=>i.value),[null,null,100,130]);
 assert.equal(r.mean,120);assert.equal(r.unit,'台斤');assert.equal(r.alert,false);
 assert.equal(r.low.price,100);assert.equal(r.high.price,140);
 assert.equal(rows(history,'A')[0].current,100);
 assert.equal(rows(history,'B')[0].percent,null);
 assert.equal(rows([...history,point('2026-12-16',131,1)])[0].alert,true);
});
test('item overrides supplier, clearing restores default and wine classification',()=>{
 const settings={items:{},suppliers:{甲:{mode:'蔬果時價'}}};
 assert.equal(modeFor(item([]),settings),'蔬果時價');
 settings.items['CP-0001']={mode:'一般食材'};
 assert.equal(modeFor(item([]),settings),'一般食材');
 settings.items['CP-0001'].mode=null;
 assert.equal(modeFor(item([]),settings),'蔬果時價');
 assert.equal(modeFor(item([]),{items:{},suppliers:{},wine:['甲']}),'酒水');
});
test('wine compares original price and retains real discounts and uncertain prices',()=>{
 const read=(a,b)=>catalogChanges([item([a,b])],'2026-06-16','2026-12-16','','','all','desc',true)[0];
 const a={...point('2026-12-01',800,1),base:1000},b={...point('2026-12-14',1000,1),base:1000};
 assert.equal(read(a,b).alert,false);assert.equal(read(a,b).delta,0);assert.equal(read(a,b).opening.price,800);
 assert.equal(read(a,{...b,base:1010,price:800}).alert,true);
 assert.equal(read({...a,base:undefined},b).missing,true);
});

test('produce defaults to market pricing independently of count exceptions',()=>{
 const prefs={produce:['甲'],items:{},suppliers:{},counts:{'CP-0001':{mode:'納入盤點',revision:1}}};
 assert.equal(modeFor(item([]),prefs),'蔬果時價');
 assert.equal(modeFor(item([]),{...prefs,items:{'CP-0001':{mode:'一般食材',revision:1}}}),'一般食材');
 assert.equal(modeFor({...item([]),supplier_name:'乙'},prefs),'一般食材');
});
