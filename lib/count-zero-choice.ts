type Slot = {zone_id:string; product_id:string};
export function needsZeroChoice(
  snapshot:{zones?:Slot[]; zero_choices?:Record<string,unknown>},
  productId:string,
  drafts:Record<string,{quantity:string}>
){
  if(snapshot.zero_choices?.[productId])return false;
  const slots=snapshot.zones?.filter(slot=>slot.product_id===productId);
  return !!slots?.length && slots.every(slot=>{
    const value=drafts[slot.zone_id+":"+productId]?.quantity;
    return !!value?.trim() && Number(value)===0;
  });
}
