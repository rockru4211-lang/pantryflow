'use client';
import {useEffect,useMemo,useSyncExternalStore} from 'react';
import {recipeCatalogRead} from '@/lib/recipe-catalog-read';
import {supabase} from '@/lib/supabase-browser';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';

export function useRecipeCatalog(storeId?:string){
 const source=useMemo(()=>recipeCatalogRead<Row>(async signal=>{
  const {data,error}=await supabase.rpc('get_purchase_catalog_baseline' as never,{p_store_id:storeId} as never).abortSignal(signal);
  if(error||!Array.isArray(data))throw error||new Error('Invalid catalog');
  return data as Row[];
 }),[storeId]);
 const snapshot=useSyncExternalStore(source.subscribe,source.get,source.get);
 useEffect(()=>{
  if(!storeId)return;
  const check=()=>{if(!document.hidden)void source.load();};
  const refresh=()=>{void source.load(true);};
  let channel:BroadcastChannel|undefined;
  try{
   if(typeof BroadcastChannel==='function')channel=new BroadcastChannel('beape-prices');
  }catch{/* Focus and expiration still refresh prices without cross-tab messaging. */}
  if(channel)channel.onmessage=refresh;
  window.addEventListener('focus',check);
  window.addEventListener('online',refresh);
  void source.load();
  return ()=>{
   source.stop();
   channel?.close();
   window.removeEventListener('focus',check);
   window.removeEventListener('online',refresh);
  };
 },[storeId,source]);
 return {...snapshot,load:source.load,replace:source.replace};
}
