import {receiptRead} from './receipt-read.ts';

type Result={data:Blob|null;error:unknown};
// Keep retries scoped to the current document and authenticated user.
export async function readReceiptPhoto(signal:AbortSignal,download:(signal:AbortSignal)=>PromiseLike<Result>,sign:()=>PromiseLike<{data:{signedUrl:string}|null;error:unknown}>,retry:()=>void){
 try{
  const file=await receiptRead(download,signal,20000);
  if(file.error||!file.data?.size)throw file.error||Error('EMPTY_PHOTO');
  if(signal.aborted)throw Error('CANCELLED');
  return URL.createObjectURL(file.data);
 }catch(err){
  if(signal.aborted)throw err;
  retry();
  const signed=await receiptRead(sign,signal,25000);
  if(signed.error||!signed.data?.signedUrl)throw Error('SOURCE_UNAVAILABLE');
  return signed.data.signedUrl;
 }
}
