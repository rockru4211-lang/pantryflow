import test from 'node:test';
import assert from 'node:assert/strict';
import {needsZeroChoice} from '../lib/count-zero-choice.ts';

const zones=['cold','bar'].map(zone_id=>({zone_id,product_id:'p'}));
const drafts={'cold:p':{quantity:'0'},'bar:p':{quantity:'0.00'}};
test('only explicit zero in every area prompts for this product',()=>{
  assert.ok(needsZeroChoice({zones},'p',drafts));
  assert.ok(!needsZeroChoice({zones},'other',drafts));
  assert.ok(!needsZeroChoice({zones},'p',{'cold:p':drafts['cold:p']}));
  for(const quantity of ['',' ','0.5','2','-1','invalid']){
    assert.ok(!needsZeroChoice({zones},'p',{...drafts,'bar:p':{quantity}}));
  }
});
test('a shared choice suppresses repeats only within its session',()=>{
  for(const choice of ['keep','remove']){
    assert.ok(!needsZeroChoice({zones,zero_choices:{p:{choice}}},'p',drafts));
  }
  assert.ok(needsZeroChoice({zones},'p',drafts));
});
