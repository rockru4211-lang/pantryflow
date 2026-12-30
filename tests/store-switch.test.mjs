import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {settleLoginDevice} from '../lib/login-device-setup.ts';
import {operationDeadline} from '../lib/operation-deadline.ts';

const compile=code=>ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const parse=path=>ts.createSourceFile(path,readFileSync(new URL(path,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const client=parse('../app/pilot/pilot-client.tsx');
const component=client.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='PilotClient');
const switchNode=component.body.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='switchWorkspaceStore');
const policy=parse('../lib/app-workspace.ts');
const parseNode=policy.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='parseAppContext');
const storeModule={exports:{}};
runInNewContext(compile(readFileSync(new URL('../lib/baihuayuan.ts',import.meta.url),'utf8')),storeModule);

function harness({contextError,registrationError,missingTarget=false,wrongUser=false,readOnly=false,settling,contextDelay,timeout}={}){
 const events=[],writes=[];
 const stores=[{id:'one',name:'BeApe',organization_id:'org',role:'SUPERVISOR',access_mode:'EDIT'},
  ...missingTarget?[]:[{id:'two',name:'Gras',organization_id:'org',role:'SUPERVISOR',access_mode:readOnly?'VIEW':'EDIT'}]];
 const scope={exports:{},storePins:{current:new Map()},pinStore:(pins,user,id)=>{pins.set(user,id);writes.push(['memory','count-store:'+user,id]);},session:{user:{id:'actor'}},workspaceUser:{current:'actor'},authOperation:{current:false},workspaceRequest:{current:0},
  normalizeBaihuayuanStores:storeModule.exports.normalizeBaihuayuanStores,deviceId:()=> 'device',
  settleLoginDevice:async(...args)=>{events.push('settle');if(settling)await settling();return settleLoginDevice(...args);},
  operationDeadline:(run,milliseconds)=>operationDeadline(run,timeout??milliseconds),
  supabase:{rpc:(name,args)=>({abortSignal:async()=>{
   events.push(name);
   if(name==='get_app_context'){if(contextDelay)await contextDelay();return {data:{user_id:wrongUser?'other':'actor',stores},error:contextError};}
   assert.equal(name,'register_app_device');assert.equal(args.p_store_id,'two');
   return {data:{authorized:true,device_type:'PERSONAL',remember_device:true,reauth_days:7,choice_required:false},error:registrationError};
  }})},
  rememberStoreNavigation:(...args)=>{events.push('navigation');writes.push(['navigation',...args]);},
  setStores:value=>{events.push('stores');writes.push(['stores',value]);},
  setReauthStores:()=>{},
  setSelectedStoreId:value=>{events.push('selected');writes.push(['selected',value]);},
  localStorage:{setItem:(...args)=>writes.push(['memory',...args])},
 };
 runInNewContext(compile(parseNode.getText(policy)),scope);
 runInNewContext(compile(switchNode.getText(client)),scope);
 return {scope,events,writes,switch:(navigation)=>scope.switchWorkspaceStore('two',navigation)};
}

for(const [name,options] of [
 ['context read failure',{contextError:{message:'offline'}}],
 ['revoked target store',{missingTarget:true}],
 ['another authenticated identity',{wrongUser:true}],
 ['target device rejection',{registrationError:{message:'APP_FORBIDDEN'}}],
])test(`${name} cannot change the selected store, navigation or remembered data store`,async()=>{
 const h=harness(options);
 await assert.rejects(h.switch({view:'members',memberStartPage:'new'}));
 assert.deepEqual(h.writes,[]);
});

test('switching publishes target permissions and navigation only after device checks complete',async()=>{
 let settle;const h=harness({readOnly:true,settling:()=>new Promise(resolve=>{settle=resolve;})});
 const navigation={view:'members',memberStartPage:'new'};
 const pending=h.switch(navigation);
 while(!settle)await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.writes,[]);
 settle();await pending;
 assert.deepEqual(h.events,['get_app_context','register_app_device','settle','navigation','stores','selected']);
 const fresh=h.writes.find(([kind])=>kind==='stores')[1];
 assert.equal(fresh.find(store=>store.id==='two').access_mode,'VIEW');
 assert.deepEqual(h.writes.find(([kind])=>kind==='navigation'),['navigation','actor','two',navigation]);
 assert.deepEqual(h.writes.find(([kind])=>kind==='selected'),['selected','two']);
 assert.deepEqual(h.writes.find(([kind])=>kind==='memory'),['memory','count-store:actor','two']);
});

test('an identity change during device checking cancels the stale switch without any commit',async()=>{
 let settle;const h=harness({settling:()=>new Promise(resolve=>{settle=resolve;})});
 const pending=h.switch({view:'business'});
 while(!settle)await new Promise(resolve=>setImmediate(resolve));
 h.scope.workspaceUser.current='different-user';settle();
 await assert.rejects(pending,/STORE_ACCESS_CHANGED/);
 assert.deepEqual(h.writes,[]);
});


test('a stalled switch releases the caller and its late result cannot change stores',async()=>{
 let release;
 const h=harness({timeout:5,contextDelay:()=>new Promise(resolve=>{release=resolve;})});
 await assert.rejects(h.switch({view:'receiving'}),/REQUEST_TIMEOUT/);
 release();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.events,['get_app_context']);
 assert.deepEqual(h.writes,[]);
});

test('desktop store switching carries the table and month without carrying the open record',async()=>{
 const file=parse('../app/pilot/authenticated-workspace.tsx');
 const content=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='WorkspaceContent');
 const declaration=content.body.statements.filter(ts.isVariableStatement).flatMap(n=>[...n.declarationList.declarations]).find(n=>n.name.getText(file)==='changeStore');
 const calls=[];
 const scope={exports:{},switchLock:{current:false},setSwitchError(){},leaveCount:{current:async()=>true},
  selectedStoreId:'one',editedScope:{current:''},desktop:true,demo:false,archiveId:undefined,
  currentBusinessType:'SINGLE_RESTAURANT',role:'LOGISTICS',view:'receiving',navRoot:'receiving',
  receiptDateRange:{from:'2026-10-26',to:'2026-11-02'},
  inventoryStartTab:'total',tableMonth:{view:'receiving',month:'2026-10'},currentTableMonth:'2026-10',
  stores:[{id:'two',name:'Gras'}],setSwitchingTo(){},onStoreChange:async(...args)=>calls.push(args)};
 runInNewContext(compile('exports.changeStore = '+declaration.initializer.getText(file)),scope);
 assert.equal(await scope.exports.changeStore('two'),true);
 assert.equal(calls[0][0],'two');
 assert.equal(calls[0][1].view,'receiving');
 assert.equal(calls[0][1].tableMonth.month,'2026-10');
 assert.equal(calls[0][1].receiptDateRange.from,'2026-10-26');
 assert.equal(calls[0][1].receiptDateRange.to,'2026-11-02');
 assert.ok(Object.hasOwn(calls[0][1],'receiptBatchId'));
 assert.equal(calls[0][1].receiptBatchId,undefined);
});

test('a refresh cannot substitute a remaining store when the pinned one requires reauthentication',async()=>{
 const loadNode=component.body.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='loadWorkspace');
 const {resolveStore,preferredStoreId}=await import('../lib/workspace-store.ts');
 for(const [current,other] of [['BeApe','Gras'],['Gras','BeApe']]){
  const calls=[],writes=[],session={user:{id:'actor'},access_token:'token'};
  const scope={exports:{},workspaceUser:{current:'actor'},workspaceToken:{current:'token'},workspaceRequest:{current:0},
   devicePreference:{},storePins:{current:new Map([['actor',current]])},preferredStoreId,resolveStore,
   checkCompatibility:async()=>true,readLoginMemory:()=>null,parseOwnerSetup:()=>({required:false}),
   normalizeBaihuayuanStores:storeModule.exports.normalizeBaihuayuanStores,
   setSelectedStoreId:id=>writes.push(id),setBlockedStore:value=>writes.push(value),
   supabase:{from:()=>({select:()=>({eq:()=>({single:async()=>({data:{role:'STAFF'}})})})}),
    rpc:async name=>{calls.push(name);return {data:name==='management_invitation'?{invitations:[]}:name==='get_app_context'?{
     user_id:'actor',stores:[{id:other,name:other,organization_id:'org',role:'STAFF',access_mode:'EDIT'}],reauth_stores:[{id:current,name:current}]
    }:{}};}}};
  for(const key of ['WorkspaceError','Session','Invitations','Busy','Initializing'])scope['set'+key]=()=>{};
  runInNewContext(compile(parseNode.getText(policy)),scope);
  runInNewContext(compile(loadNode.getText(client)),scope);
  await scope.loadWorkspace(session);
  assert.equal(writes.length,1);
  assert.equal(writes[0].name,current);
  assert.equal(writes[0].expired,true);
  assert.equal(calls.includes('register_app_device'),false);
 }
});
