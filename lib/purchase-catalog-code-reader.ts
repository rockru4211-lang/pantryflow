import {activePurchaseCatalogCodes,type PurchaseCatalogCodeRow} from './purchase-catalog-codes';
import {operationDeadline} from './operation-deadline';
import {supabase} from './supabase-browser';

export async function readPurchaseCatalogCodes(storeId:string,signal?:AbortSignal){
 const {data,error}=await operationDeadline(deadline=>supabase.rpc('get_purchase_catalog_baseline' as never,{
  p_store_id:storeId,
 } as never).abortSignal(signal?AbortSignal.any([signal,deadline]):deadline));
 if(error)throw error;
 return data===null?undefined:activePurchaseCatalogCodes(data as PurchaseCatalogCodeRow[]);
}
