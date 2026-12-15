// Only aliases of the same size share a label. Unknown packaging retains its spelling.
const labels=new Map<string,string>([
 ['斤','台斤'],['台斤','台斤'],['臺斤','台斤'],['兩','台兩'],['台兩','台兩'],['臺兩','台兩'],
 ['公斤','公斤'],['kg','公斤'],['公克','克'],['克','克'],['g','克'],
 ['升','公升'],['公升','公升'],['l','公升'],['毫升','ml'],['ml','ml'],
]);
export function measureUnit(value?:string|null){
 const unit=value?.trim()||'';
 return labels.get(unit.normalize('NFKC').toLowerCase())??unit;
}
export function measureOptions(values:(string|null|undefined)[]){
 return [...new Set(values.map(measureUnit).filter(Boolean))];
}
