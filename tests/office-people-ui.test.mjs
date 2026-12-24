import * as dataAccess from '../lib/data-access.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
function load(path,mocks={}){
 const source=readFileSync(new URL(path,import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('exports','require',compiled)(exports,name=>name.endsWith('.css')?{}:name in mocks?mocks[name]:require(name));return exports;
}
const {FormalAppShell}=load('../app/pilot/app-shell.tsx',{'@/lib/supabase-browser':{},'./inventory-catalog':{displayTime:String},'./daisy-logo':{default:()=>null},'@/lib/app-workspace':{roleLabel:()=> '行政'}});
const PersonSettings=load('../app/pilot/person-function-settings.tsx',{'@/lib/supabase-browser':{},'@/lib/app-workspace':{},'@/lib/operation-deadline':{},'@/lib/data-access':dataAccess,'@/lib/people-settings':{functionLabels:{FIELD:'現場作業',OFFICE:'行政作業',MANAGE:'系統管理'},workFunctions:p=>p.work_functions},'./workspace-edit-dialog':{default:({title,children})=>React.createElement('dialog',{'aria-label':title},children)},'./person-onboarding-permissions':{default:({disabled})=>React.createElement('button',{disabled},'新人報到權限')},'./person-removal':{default:()=>null},'./person-pin-settings':{default:()=>React.createElement('p',null,'PIN 已設定；調整權限不影響原 PIN')},'./staff-invitation-card':{default:()=>null}}).default;
const stores=[{id:'a',name:'BeApe'},{id:'b',name:'Gras'}];
test('administrative sidebar exposes people without changing the active role',()=>{
 const props={role:'LOGISTICS',businessType:'SINGLE_RESTAURANT',storeName:'BeApe',stores,storeId:'a',view:'home',onNavigate(){},onStoreChange(){}};
 const enabled=renderToStaticMarkup(React.createElement(FormalAppShell,{...props,peopleManagementEnabled:true}));
 const disabled=renderToStaticMarkup(React.createElement(FormalAppShell,{...props,peopleManagementEnabled:false}));
 assert.match(enabled,/>人員管理</);assert.doesNotMatch(disabled,/>人員管理</);assert.match(enabled,/admin-web-shell/);
});
test('office editor enables work permissions and removal but locks system grants',()=>{
 const person={user_id:'target',display_name:'小明',work_functions:['FIELD'],stores:[{id:'a',name:'BeApe',uses_pin:true}],can_edit_functions:true,can_remove:true};
 const props={person,stores,storeId:'a',managementStoreIds:[],onClose(){},onSaved:async()=>{}};
 const html=renderToStaticMarkup(React.createElement(PersonSettings,props));
 const checkboxes=[...html.matchAll(/<input type="checkbox"[^>]*>/g)].map(x=>x[0]);
 assert.equal(checkboxes.length,11);assert.match(html,/報到負責人/);assert.match(checkboxes[0],/disabled/);assert.doesNotMatch(html,/aria-label="設備維修(?:查看|編輯)"/);assert.match(html,/設備維修已包含在現場基本作業/);assert.doesNotMatch(checkboxes[3],/disabled/);assert.doesNotMatch(checkboxes[4],/disabled/);assert.match(html,/加選功能權限/);assert.doesNotMatch(html,/更多權限/);
 assert.match(html,/新人報到權限/);assert.match(html,/停用人員/);assert.match(html,/調整權限不影響原 PIN/);
 const manager=renderToStaticMarkup(React.createElement(PersonSettings,{...props,managementStoreIds:['a','b']}));
 assert.doesNotMatch([...manager.matchAll(/<input type="checkbox"[^>]*>/g)].at(-1)[0],/disabled/);
});

test('the onboarding editor stays accessible above protected account settings',()=>{
 const person={user_id:'manager',display_name:'BeApe',work_functions:['FIELD','OFFICE','MANAGE'],stores:[{id:'a',name:'BeApe'}],can_edit_functions:false};
 const html=renderToStaticMarkup(React.createElement(PersonSettings,{person,stores,storeId:'a',managementStoreIds:['a'],onClose(){},onSaved:async()=>{}}));
 assert.match(html,/<button>新人報到權限<\/button>/);
 assert.ok(html.indexOf('新人報到權限')<html.indexOf('可操作門市'));
 assert.match(html,/<input[^>]*disabled[^>]*value="BeApe"/);
});

test('new personnel uses one edit dialog with staff self-activation and automatic default store',()=>{
 const html=renderToStaticMarkup(React.createElement(PersonSettings,{stores,storeId:'a',managementStoreIds:[],onClose(){},onSaved:async()=>{}}));
 assert.match(html,/people-inline-form/);assert.match(html,/由本人設定 6 位數 PIN/);assert.match(html,/儲存並產生邀請/);assert.doesNotMatch(html,/type="password"/);assert.match(html,/套用後勤/);assert.match(html,/<dialog/);assert.doesNotMatch(html,/邀請連結|預設門市|更多權限/);
});


test('unified mobile navigation is identical for staff, supervisor, office and owner',()=>{
 for(const role of ['STAFF','SUPERVISOR','LOGISTICS','OWNER']){
  const html=renderToStaticMarkup(React.createElement(FormalAppShell,{role,businessType:'SINGLE_RESTAURANT',storeName:'BeApe',stores,storeId:'a',view:'home',mobileWorkflow:true,peopleManagementEnabled:true,onNavigate(){},onStoreChange(){}}));
  assert.match(html,/beape-field-shell/);
  assert.doesNotMatch(html,/admin-web-shell|admin-desktop-nav|role-ribbon|aria-label="設定"/);
  const nav=html.match(/<nav class="shell-bottom-nav mobile-capsule-nav"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...nav.matchAll(/<span>([^<]+)<\/span>/g)].map(m=>m[1]),['首頁','設定']);
  assert.match(html,/aria-label="目前門市"/);
 }
});
