export type PurchaseCatalogCodeRow={
 item_code?:string|null;
 legacy_item_code?:string|null;
 item_name:string;
 archived?:boolean;
};

export type PurchaseCatalogCode={code:string;name:string};

export function activePurchaseCatalogCodes(rows:PurchaseCatalogCodeRow[]){
 const result:Record<string,PurchaseCatalogCode>=Object.create(null);
 const ambiguous=new Set<string>();
 for(const row of rows){
  const {item_code:code,legacy_item_code:legacy}=row;
  if(row.archived||!code||!/^CP-\d+$/.test(code)||!legacy)continue;
  if(result[legacy]&&result[legacy].code!==code)ambiguous.add(legacy);
  result[legacy]={code,name:row.item_name};
 }
 for(const legacy of ambiguous)delete result[legacy];
 return result;
}
