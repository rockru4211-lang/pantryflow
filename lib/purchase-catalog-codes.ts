export type PurchaseCatalogCodeRow={
 pack_code?:string;pack_name?:string;
 item_code?:string|null;
 legacy_item_code?:string|null;
 display_name?:string|null;
 item_name:string;
 archived?:boolean;
};

export type PurchaseCatalogCode={code:string;name:string};

export function activePurchaseCatalogCodes(rows:PurchaseCatalogCodeRow[]){
 const result:Record<string,PurchaseCatalogCode>=Object.create(null);
 const ambiguous=new Set<string>();
 for(const row of rows){
  const code=row.pack_code||row.item_code,legacy=row.legacy_item_code;
  if(row.archived||!code||!/^CP-\d+$/.test(code))continue;
  const title={code,name:row.pack_name||row.display_name||row.item_name};
  result[code]=title;
  if(row.item_code&&/^CP-\d+$/.test(row.item_code))result[row.item_code]=title;
  if(!legacy||/^CP-\d+$/.test(legacy))continue;
  if(result[legacy]&&result[legacy].code!==code)ambiguous.add(legacy);
  result[legacy]=title;
 }
 for(const legacy of ambiguous)delete result[legacy];
 return result;
}
