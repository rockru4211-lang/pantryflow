import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveStore,preferredStoreId,pinStore,personalForAll} from '../lib/workspace-store.ts';
const beape={id:'a',default_store_id:'a'},gras={id:'b'};
const storage=()=>{const data=new Map();return {getItem:key=>data.get(key),setItem:(k,v)=>data.set(k,v)};};
test('refresh and reload stay pinned even after another tab changes stores',()=>{
 globalThis.localStorage=storage();
 const first=storage(),second=storage();
 try{
  globalThis.sessionStorage=first;
  const pins=new Map();
  pinStore(pins,'actor','b');
  globalThis.sessionStorage=second;
  pinStore(new Map(),'actor','a',true);
  assert.equal(preferredStoreId(new Map(),'actor'),'a');
  globalThis.sessionStorage=first;
  assert.equal(preferredStoreId(pins,'actor'),'b');
  assert.equal(preferredStoreId(new Map(),'actor'),'b');
  assert.equal(preferredStoreId(pins,'other'),'');
 }finally{delete globalThis.localStorage;delete globalThis.sessionStorage;}
});
test('missing, disabled and expired targets do not silently select the remaining store',()=>{
 assert.equal(resolveStore([gras,beape],''),beape);
 for(const [selected,other] of [[beape,gras],[gras,beape]]){
  assert.equal(resolveStore([other],selected.id),undefined);
  assert.equal(resolveStore([other,{...selected,is_active:false}],selected.id),undefined);
  assert.equal(resolveStore([other,selected],selected.id),selected);
  const pins=new Map();pinStore(pins,'user',selected.id);
  assert.equal(preferredStoreId(pins,'user'),selected.id);
 }
});
test('mixed device eligibility uses shared sessions without transferring trust',()=>{
 const allowed={remember_device:true,reauth_days:7,choice_required:true,personal_allowed:true};
 const restricted={...allowed,personal_allowed:false};
 const manager={...restricted,can_authorize_personal:true};
 for(const choice of [undefined,false,true]){
  assert.equal(personalForAll([allowed,restricted],choice),false);
  assert.equal(personalForAll([restricted,allowed],choice),false);
  assert.equal(personalForAll([allowed,{...allowed,remember_device:false}],choice),false);
  assert.equal(personalForAll([allowed,{...allowed,reauth_days:0}],choice),false);
  assert.equal(personalForAll([allowed,manager],choice),choice===true);
  assert.equal(personalForAll([allowed,allowed],choice),choice!==false);
  assert.equal(personalForAll([{...allowed,choice_required:false,device_type:'SHARED'},allowed],choice),false);
 }
});
