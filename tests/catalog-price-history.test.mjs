import test from 'node:test';
import assert from 'node:assert/strict';
import {priceRange,catalogChanges,reviewFor,discountHint} from '../lib/catalog-price-history.ts';

const point=(date,price,store='A',supplier='測試')=>({date,price,store,supplier,live:true});
const item=(prices,code='CP-0010')=>({item_code:code,item_name:'測試原料',purchase_unit:'桶',specification:'18L',supplier_name:'測試',purchase_history:prices});
const history=[point('2026-09-10',950),point('2026-09-13',950,'B'),point('2026-10-06',970,'B'),point('2026-12-02',1050),point('2026-12-08',1050,'B')];
const read=(rows,store='',search='',direction='all',sort='desc')=>catalogChanges(rows,'2026-09-15','2026-12-15',store,search,direction,sort);
test('three-month changes retain the opening quote and later flat purchases',()=>{
 const [r]=read([item(history)]);
 assert.equal(r.opening.date,'2026-09-13');assert.equal(r.latest.date,'2026-12-08');
 assert.equal(r.delta,100);assert.equal(r.percent.toFixed(2),'10.53');assert.equal(r.alert,true);
 assert.deepEqual(r.history.map(h=>h.change?.percent.toFixed(2)),['0.00','8.25','2.11',undefined]);
 assert.equal(read([item(history)],'A')[0].latest.date,'2026-12-02');
 assert.equal(read([item(history)],'B')[0].history.length,3);
 assert.equal(read([item(history)],'','cp-0010','alert').length,1);
});
test('directions, alert cutoff, sort and returns to opening price',()=>{
 const series=[110,90,120,100].map((n,i)=>item([point('2026-10-01',100),point('2026-11-02',105),point('2026-12-01',n)],'CP-000'+i));
 assert.deepEqual(read(series).map(r=>r.delta),[20,10,0,-10]);
 assert.deepEqual(read(series,'','','alert').map(r=>r.delta),[20]);
 assert.equal(read(series,'','','down')[0].delta,-10);
 assert.equal(read(series,'','','all','asc')[0].delta,-10);
});
test('do not mix vendors, future purchases, unchanged prices or archived items',()=>{
 const prices=[point('2026-09-02',90),point('2026-12-02',90),point('2026-12-10',110,'A','其他'),point('2026-12-20',160)];
 assert.deepEqual(read([item(prices),{...item(history),archived:true},item(history,'F123')]),[]);
 assert.deepEqual(catalogChanges([item(history)],'2026-12-09','2026-12-15','','','all','desc'),[]);
});
test('date periods use Taipei calendar dates, clamp month ends and year boundaries',()=>{
 assert.equal(priceRange('2026-12-15','month'),'2026-12-01');
 assert.equal(priceRange('2026-12-15','3'),'2026-09-15');
 assert.equal(priceRange('2024-08-31','6'),'2024-02-29');
 assert.equal(priceRange('2026-01-31','3'),'2025-10-31');
});
test('discount evidence does not mute an increase until the matching pair is reviewed',()=>{
 const a={...point('2026-10-01',800),token:'a',base:1000};
 const b={...point('2026-11-01',1000),token:'b',base:1000};
 assert.match(discountHint(a,b),/期初有折扣/);
 assert.match(discountHint({...a,base:undefined},b),/未記錄/);
 assert.equal(reviewFor(a,b).quiet,false);
 const reviewed={...b,reviews:{a:{reason:'前次優惠',note:'核對',revision:1}}};
 assert.equal(reviewFor(a,reviewed).quiet,true);
 assert.equal(reviewFor({...a,token:'c'},reviewed).review,undefined);
 assert.equal(reviewFor(a,{...b,reviews:{a:{reason:'廠商調漲'}}}).quiet,false);
 assert.equal(read([item([a,reviewed])])[0].percent,25);
});
test('compare package prices per piece without cent noise',()=>{
 const pack={pack_code:'CP-0001',pack_unit:'瓶',pack_name:'測試'};
 const a={...item([point('2026-10-01',1200.01)],'CP-0001'),...pack,pack_count:12};
 const b={...item([point('2026-11-01',600.01)],'CP-0002'),...pack,pack_count:6};
 assert.deepEqual(read([a,b]),[]);
 b.purchase_history.push(point('2026-12-01',660));
 const [row]=read([a,b],'','CP-0002');
 assert.equal(row.delta,10);assert.equal(row.unit,'瓶');assert.equal(row.code,pack.pack_code);
});

const quote=(price,base,date='2026-12-01')=>({...point(date,price),base});
const paid=(points,comparison='previous',direction='all',wine=true)=>catalogChanges([item(points)],'2026-09-15','2026-12-15','','',direction,'desc',wine,comparison)[0];
test('wine shows paid change separately from original price alert',()=>{
 const points=[quote(770,1100,'2026-10-01'),quote(880,1100)];
 const r=paid(points);
 assert.equal(r.cause.label,'折扣減少');
 assert.equal(r.delta,110);
 assert.equal(r.percent.toFixed(1),'14.3');
 assert.equal(r.alert,false);
 assert.equal(r.cause.rate,-10);
 assert.equal(r.cause.saving,-110);
 assert.equal(paid(points,'previous','alert'),undefined);
 assert.equal(paid(points,'previous','up').delta,110);
 assert.equal(paid(points,'previous','down'),undefined);
});
test('distinguish constant rates, changed rates, unavailable evidence and offsetting price changes',()=>{
 const cause=(a,b)=>paid([{...a,date:'2026-10-01'},b]).cause.label;
 assert.equal(cause(quote(700,1000),quote(840,1200)),'原價調漲');
 assert.equal(cause(quote(1100,1100),quote(1000,1000)),'原價調降');
 assert.equal(cause(quote(880,1100),quote(770,1100)),'折扣增加');
 assert.equal(cause(quote(700,1000),quote(960,1200)),'原價及折扣異動');
 assert.equal(cause(quote(700,1000),quote(700,1400)),'原價及折扣異動');
 assert.equal(cause(quote(700),quote(950,1000)),'待確認');
 assert.equal(cause(quote(700,600),quote(950,1000)),'待確認');
});
test('previous and cumulative comparisons use the correct review pair and keep earlier history',()=>{
 const points=[quote(700,1000,'2026-08-31'),quote(770,1100,'2026-11-01'),quote(880,1100)];
 assert.equal(paid(points).opening.price,770);
 assert.equal(paid(points).history.length,3);
 assert.equal(paid(points,'period').opening.price,700);
 assert.equal(paid(points,'period').cause.label,'原價及折扣異動');
 assert.equal(paid(points,'previous','up',false).cause.group,'折扣異動');
 assert.equal(paid([points[0],points[2],quote(880,1100,'2026-12-02')]),undefined);
});
