'use client';
import WorkspaceEditDialog from './workspace-edit-dialog';
import {useEffect,useRef,useState} from 'react';
import {Trash2} from 'lucide-react';
import {supabase} from '@/lib/supabase-browser';
import {dataFeatures,dataFeatureLabels,type DataAccess} from '@/lib/data-access';
import type {Json} from '@/lib/database.types';
import {appError} from '@/lib/app-workspace';
import {operationDeadline} from '@/lib/operation-deadline';
import {functionLabels,workFunctions,type Person,type PeopleStore,type WorkFunction} from '@/lib/people-settings';
import PersonRemoval from './person-removal';
import PersonOnboardingPermissions, {type OnboardingGrant} from './person-onboarding-permissions';
import PersonPinSettings from './person-pin-settings';
import StaffInvitationCard from './staff-invitation-card';

type Draft={name:string;identifier:string;stores:Record<string,'EDIT'|'VIEW'>;functions:WorkFunction[];defaultStore:string;features:DataAccess};
function initial(person:Person|undefined,stores:PeopleStore[]):Draft{return {features:person?.data_access||{},name:person?.display_name||'',identifier:'',stores:person?Object.fromEntries(person.stores.map(s=>[s.id,s.access_mode||'EDIT'])):{},functions:person?workFunctions(person):['FIELD'],defaultStore:person?.default_store_id||person?.stores[0]?.id||stores[0]?.id||''};}
export default function PersonFunctionSettings({person,stores,storeId,managementStoreIds,onClose,onSaved,initialMode='edit'}:{initialMode?:'edit'|'pin'|'remove';person?:Person;managementStoreIds:string[];stores:PeopleStore[];storeId:string;onClose:()=>void;onSaved:(outcome?:'removed'|'pin')=>Promise<unknown>}){
 const lock=useRef(false),attempt=useRef<{signature:string;id:string}|undefined>(undefined);
 const [draft,setDraft]=useState(()=>initial(person,stores)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [removing,setRemoving]=useState(initialMode==='remove');
 const createdId=useRef('');
 const [ready,setReady]=useState(false);
 const [receipt,setReceipt]=useState<{activationCode:string;expiresInDays:number;loginIdentifier:string}>();
 const editable=!person||(!person.is_removed&&person.can_edit_functions===true);
 const [onboarding,setOnboarding]=useState<OnboardingGrant>();
 const onboardingChanged=!!onboarding&&onboarding.saved!==onboarding.enabled;
 const settingsChanged=JSON.stringify(draft)!==JSON.stringify(initial(person,stores));
 const [sign,setSign]=useState<{id:string;name:string;prior:boolean;enabled:boolean}[]>([]);
 const [signStatus,setSignStatus]=useState<'loading'|'error'|'restricted'|'ready'>('loading');
 const target=person?.user_id;
 useEffect(()=>{
   let live=true;
   if(target)void supabase.rpc('store_signer_settings',{p_user_id:target}).then(({data,error})=>{
     if(!live)return;
     setSignStatus(error?'error':Array.isArray(data)&&data.length?'ready':'restricted');
     setSign(Array.isArray(data)?(data as {id:string;name:string;enabled:boolean}[]).map(row=>({...row,prior:row.enabled})):[]);
   });
   return ()=>{live=false;};
 },[target]);
 const changes=sign.filter(row=>row.prior!==row.enabled);
 const signChanged=changes.length>0;
 const changed=settingsChanged||onboardingChanged||signChanged;
 const listed=[...new Map([...stores,...(person?.stores||[])].map(s=>[s.id,s])).values()];
 useEffect(()=>{if(!changed||receipt)return;const warn=(e:BeforeUnloadEvent)=>e.preventDefault();window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[changed,receipt]);
 const close=()=>{if(lock.current||busy)return;if(receipt&&!ready){if(!window.confirm('權限尚未確認，關閉後請至人員管理核對並重新產生邀請。'))return;void onSaved();}if(changed&&!receipt&&!window.confirm('尚未儲存，確定捨棄修改？'))return;onClose();};
 const update=<K extends keyof Draft>(key:K,value:Draft[K])=>setDraft(d=>({...d,[key]:value}));
 const toggleFunction=(fn:WorkFunction)=>update('functions',draft.functions.includes(fn)?draft.functions.filter(f=>f!==fn):[...draft.functions,fn]);
 async function save(){
  if(changes.some(row=>row.enabled&&(onboarding?.enabled===false||draft.stores[row.id]!=='EDIT'))){setError('請確認新人報到權限已開啟，且簽署門市設為可操作。');return;}
  if(lock.current||(!editable&&!onboardingChanged&&!signChanged))return;
  if(ready)return;
  const selected=Object.entries(draft.stores).map(([store_id,access_mode])=>({store_id,access_mode}));
  if((!person||settingsChanged)&&(!draft.name.trim()||!selected.length||!draft.functions.some(f=>f==='FIELD'||f==='OFFICE')||!draft.stores[draft.defaultStore])){setError('請填寫姓名、至少一家門市與一項作業功能。');return;}
  const payload={p_store_id:storeId,p_user_id:person?.user_id||'',p_revision:person?.revision||'',p_name:draft.name.trim(),p_stores:selected,p_functions:draft.functions,p_default_store_id:draft.defaultStore};
  const signature=JSON.stringify({...payload,features:draft.features,onboarding:onboardingChanged?onboarding:undefined});if(attempt.current?.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};
  lock.current=true;setBusy(true);setError('');
  try{
   if(person){
    const settings={...payload,p_features:draft.features as Json,p_features_revision:person.data_access_revision||0,p_request_id:attempt.current!.id};
    const r=await operationDeadline(signal=>(signChanged&&sign
      ? supabase.rpc('save_store_signers',{p_user_id:person.user_id,p_changes:changes,p_open:onboarding?.enabled??false,p_old_open:onboarding?.saved??false,...(settingsChanged?{p_settings:settings}:{})})
      : onboardingChanged&&onboarding
      ? supabase.rpc('save_beape_onboarding_grant',{p_user_id:person.user_id,p_enabled:onboarding.enabled,p_previous:onboarding.saved,...(settingsChanged?{p_settings:settings}: {})})
      : supabase.rpc('save_person_settings',settings)).abortSignal(signal));
    if(r.error)throw r.error;if(!(r.data as unknown as {saved:boolean})?.saved)throw Error('SAVE_UNCONFIRMED');
    await onSaved();onClose();
   }else{
    const first=selected[0].store_id;
    if(!createdId.current){
    const r=await supabase.functions.invoke('manage-staff',{body:{action:'create',storeId:first,displayName:draft.name.trim(),loginIdentifier:draft.identifier.trim()||draft.name.trim(),workFunctions:draft.functions,stores:selected,defaultStoreId:draft.defaultStore}});
    if(r.error){const detail=r.error.context instanceof Response?await r.error.context.json().catch(()=>null):null;throw Error(detail?.error||r.data?.error||'CREATE_UNCONFIRMED');}
    if(!r.data?.staffId||!r.data?.login?.activationCode)throw Error('CREATE_UNCONFIRMED');
    createdId.current=r.data.staffId;setReceipt(r.data.login);
    }
    const access=await supabase.rpc('save_person_data_access',{p_store_id:first,p_user_id:createdId.current,p_permissions:draft.features as Json,p_revision:0,p_request_id:attempt.current!.id});if(access.error)throw access.error;
    setReady(true);await onSaved();
   }
  }catch(e){if(createdId.current){setError("人員已建立，尚未確認加選權限是否儲存。請重試，無須重新建檔。");return;}if((e as {message?:string})?.message?.includes('ONBOARDING_EDIT_REQUIRED')){setError('請先開啟新人報到權限，並確認該店可操作。');return;}setError(/STAFF_ALREADY_EXISTS/.test(String(e))?'此登入識別已存在，請先確認人員名單；同名人員請使用不同的登入識別。':appError(e)+(person?' 修改內容已保留；若資料已更新，請關閉後重新開啟核對。':' 若建立結果未確認，請先重新讀取人員名單，避免重複建立。'));}
  finally{lock.current=false;setBusy(false);}
 }
 if(receipt)return <WorkspaceEditDialog title={ready?'人員已建立':'確認人員權限'} busy={busy} onClose={close}>
  <section className="people-inline-form">
   <div className="people-drawer-body">
    <strong>{draft.name.trim()}（登入識別：{receipt.loginIdentifier}）</strong>
    {ready?<><p>請讓本人用自己的手機掃碼，或將連結私訊給本人。請勿轉傳到群組。</p>
     <StaffInvitationCard token={receipt.activationCode} days={receipt.expiresInDays}/></>
     :error?<p role="alert">{error}</p>:<p role="status">正在儲存權限…</p>}
   </div>
   <footer><div className="people-save-actions">
    {ready?<button type="button" className="shell-primary" disabled={busy} onClick={close}>完成</button>
     :<button type="button" className="shell-primary" disabled={busy} onClick={()=>void save()}>{busy?'儲存中…':'重試儲存權限'}</button>}
   </div></footer>
  </section>
 </WorkspaceEditDialog>;
 const disabled=busy||!editable;
 const canGrantManagement=managementStoreIds.includes(storeId)&&Object.keys(draft.stores).every(id=>managementStoreIds.includes(id));
 const functionOption=(fn:WorkFunction,description:string)=><label className="function-option" key={fn}><input type="checkbox" checked={draft.functions.includes(fn)} disabled={disabled||(fn==='MANAGE'&&!canGrantManagement)} onChange={()=>toggleFunction(fn)}/><span><strong>{functionLabels[fn]}</strong><small>{description}</small></span></label>;
 return <WorkspaceEditDialog title={person?'人員設定':'新增人員'} busy={busy} onClose={close}><section className="people-inline-form">
  <div className="people-drawer-body">
   {error&&<p className="pilot-message" role="alert">{error}</p>}
   {person?.is_removed?<section><h3>{person.display_name}・已停用</h3><p>此人員已停止登入，歷史作業紀錄保留。</p></section>:removing&&person?<PersonRemoval person={person} storeId={storeId} onCancel={()=>setRemoving(false)} onBusyChange={setBusy} onRemoved={async()=>{await onSaved('removed');onClose();}}/>:<>
    {person&&<div className="person-profile-heading"><span className="partner-avatar">{person.display_name.trim().slice(0,1)}</span><strong>{person.display_name}</strong></div>}
    {person&&initialMode==='edit'&&<PersonOnboardingPermissions userId={person.user_id} disabled={busy} grant={onboarding} onChange={setOnboarding}/>}
    {person&&initialMode==='edit'&&<fieldset className="people-access onboarding-permissions">
      <strong>報到負責人</strong>
      {signStatus!=='ready'&&<label className="function-option"><input type="checkbox" disabled/><small role="status">{signStatus==='loading'?'正在讀取簽署權限…':signStatus==='error'?'讀取失敗，請重新開啟人員設定。':'請由公司擁有者或該店其他管理主管設定，主管無法自行授權。'}</small></label>}
      {signStatus==='ready'&&<>
        {sign.filter(row=>row.prior||draft.stores[row.id]==='EDIT').map(row=><label key={row.id} className="function-option">
          <input type="checkbox" disabled={busy} checked={row.enabled} onChange={e=>setSign(sign.map(item=>item.id===row.id?{...item,enabled:e.target.checked}:item))}/>
          <span>{row.name}{row.prior&&draft.stores[row.id]!=='EDIT'?'（目前不可簽署，可取消授權）':''}</span>
        </label>)}
        <small>{sign.some(row=>row.prior||draft.stores[row.id]==='EDIT')?'僅勾選公司正式授權的門市，儲存後生效。簽署時須有新人報到及該店操作權限。':'沒有可授權的共同門市，請確認門市操作權限。'}</small>
      </>}
    </fieldset>}
    <label className="people-field">姓名<input value={draft.name} maxLength={64} disabled={disabled} onChange={e=>update('name',e.target.value)}/></label>

    <fieldset className="people-access"><legend>可操作門市</legend>{listed.map(s=><div className="people-access-row" key={s.id}><label><input type="checkbox" checked={!!draft.stores[s.id]} disabled={disabled||!stores.some(x=>x.id===s.id)} onChange={e=>{const next={...draft.stores};if(e.target.checked)next[s.id]='EDIT';else delete next[s.id];setDraft(d=>({...d,stores:next,defaultStore:next[d.defaultStore]?d.defaultStore:Object.keys(next)[0]||''}));}}/><strong>{s.name}</strong></label>{draft.stores[s.id]&&<select aria-label={`${s.name}操作權限`} value={draft.stores[s.id]} disabled={disabled} onChange={e=>update('stores',{...draft.stores,[s.id]:e.target.value as 'EDIT'|'VIEW'})}><option value="EDIT">可操作</option><option value="VIEW">僅查看</option></select>}</div>)}</fieldset>
    <fieldset className="people-access"><legend>功能權限</legend><div className="people-presets"><button type="button" className="people-edit" disabled={disabled} onClick={()=>update('functions',['FIELD',...draft.functions.filter(f=>f==='MANAGE')])}>套用現場</button><button type="button" className="people-edit" disabled={disabled} onClick={()=>update('functions',['FIELD','OFFICE',...draft.functions.filter(f=>f==='MANAGE')])}>套用後勤</button></div>{functionOption('FIELD','貨單上傳、調撥、廢棄、盤點、設備維修')}{functionOption('OFFICE','貨單明細、核對、庫存、人員管理與後續行政作業')}</fieldset>

    <fieldset className="people-access"><legend>加選功能權限</legend><p className="people-help">設備維修已包含在現場基本作業。以下功能需另外勾選；套用於此人可使用的門市。</p><div className="people-data-table"><div className="people-data-row"><strong>功能</strong><span>查看</span><span>編輯</span></div>{dataFeatures.map(key=><div className="people-data-row" key={key}><span>{dataFeatureLabels[key]}{key==='RECIPE'&&<small>手機僅顯示主食譜流程</small>}</span><input type="checkbox" aria-label={`${dataFeatureLabels[key]}查看`} checked={draft.features[key]?.view===true} disabled={disabled||person?.is_owner} onChange={e=>update('features',{...draft.features,[key]:{view:e.target.checked,edit:e.target.checked&&draft.features[key]?.edit===true}})}/><input type="checkbox" aria-label={`${dataFeatureLabels[key]}編輯`} checked={draft.features[key]?.edit===true} disabled={disabled||person?.is_owner||(key==='RECIPE'||key==='SUPPLIERS')&&!draft.functions.includes('OFFICE')} onChange={e=>update('features',{...draft.features,[key]:{view:e.target.checked||draft.features[key]?.view===true,edit:e.target.checked}})}/></div>)}</div><p className="people-help">食譜完整配方、成本及供應商付款資料，需同時具備行政作業權限。現場食譜不提供匯出。</p></fieldset>
    {(canGrantManagement||draft.functions.includes('MANAGE'))&&<fieldset className="people-access"><legend>系統權限</legend>{functionOption('MANAGE','門市與系統設定，由系統管理者授予')}</fieldset>}
    {!person&&<p className="people-help">儲存後，請讓本人掃描 QR Code 或私訊設定連結，由本人設定 6 位數 PIN。</p>}
    {person&&<PersonPinSettings initialOpen={initialMode==='pin'} person={person} disabled={busy||changed} onBusyChange={setBusy} onChanged={()=>onSaved('pin')}/>}
    {person&&!editable&&<p className="people-help">{person.stores.some(s=>s.uses_pin)?'沿用原帳號與 PIN，儲存不會重設 PIN。':'沿用既有帳號登入方式。'}{!editable&&' 此帳號由具有完整管理權限的其他管理者維護。'}</p>}

   </>}
  </div>
  <footer><div className="people-save-actions"><button type="button" className="shell-secondary" disabled={busy} onClick={close}>取消</button>{(editable||onboardingChanged||signChanged)&&!removing&&!person?.is_removed&&<button type="button" className="shell-primary" disabled={busy||(!!person&&!changed)} onClick={()=>void save()}>{busy?'儲存中…':person?'儲存':'儲存並產生邀請'}</button>}</div>{!removing&&(person?.can_remove&&!person.is_owner&&<div className="person-remove-entry"><button type="button" className="people-remove" disabled={busy||changed} onClick={()=>{setError('');setRemoving(true);}}><Trash2/>停用人員</button>{changed&&<small>請先儲存或捨棄目前修改，再停用人員。</small>}</div>)}</footer>
 </section></WorkspaceEditDialog>;
}
