export type GalleryPhoto={reserve_month?:string;supplier?:string;entered?:boolean;id:string;path:string;mime:string;uploaded:string;uploader:string;retake:boolean};
export function taipeiDay(time=Date.now()){
 return new Date(time+8*3600000).toISOString().slice(0,10);
}
export function shiftDate(day:string,days:number){
 return new Date(Date.parse(day)+days*86400000).toISOString().slice(0,10);
}
export function galleryRange(filter:string,custom:string,today=taipeiDay()){
 const start=filter==='本月'?today.slice(0,8)+'01':filter==='昨天'?shiftDate(today,-1):filter==='今天'?today:custom;
 return {p_from:start,p_until:shiftDate(filter==='本月'?today:start,1)};
}
export function byUploadDay(photos:GalleryPhoto[]){
 const groups=new Map<string,GalleryPhoto[]>();
 for(const photo of photos){
  const day=taipeiDay(Date.parse(photo.uploaded));
  if(!groups.has(day))groups.set(day,[]);
  groups.get(day)!.push(photo);
 }
 return [...groups];
}
