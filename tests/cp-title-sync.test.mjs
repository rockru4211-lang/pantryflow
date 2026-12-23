import test from 'node:test';
import assert from 'node:assert/strict';
import {activePurchaseCatalogCodes} from '../lib/purchase-catalog-codes.ts';

test('CP title survives missing or ambiguous legacy keys and grouped packages',()=>{
 const row={item_name:'原名',display_name:'正式名稱',item_code:'CP-9001'};
 const codes=activePurchaseCatalogCodes([row,{...row,item_code:'CP-9002',legacy_item_code:'F01'},
  {...row,item_code:'CP-9003',legacy_item_code:'F01'},{...row,item_code:'CP-9004',archived:true},
  {...row,item_code:'CP-9005',pack_code:'CP-9006',pack_name:'共用包裝'}]);
 assert.equal(codes['CP-9001'].name,'正式名稱');
 assert.equal(codes.F01,undefined);
 assert.equal(codes['CP-9004'],undefined);
 assert.equal(codes['CP-9005'].name,'共用包裝');
 assert.equal(codes['CP-9006'].name,'共用包裝');
 assert.equal(row.item_name,'原名');
});
