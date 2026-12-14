// Imported recipe usage labels remain in their original records for lookup.
export function isHistoricalUsageLabel(name:string){
 return /\s*\d+(?:\s*[/.]\s*\d+)?\s*(?:支|枝|根|匙)\s*$/iu.test(name.split(/·\s*原表計價基準/u)[0].normalize('NFKC'));
}

export function uniqueCatalogCodes<T>(items:T[],code:(item:T)=>string|undefined){
 const seen=new Set<string>();
 return items.filter(item=>{
  const value=code(item)?.trim();
  if(!value||seen.has(value))return false;
  seen.add(value);
  return true;
 });
}
