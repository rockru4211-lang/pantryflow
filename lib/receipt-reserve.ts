// The original receipt date never changes. A monthly allocation uses day 1 for range filters.
export function nextReceiptMonth(day:string){
 const [year,month]=day.split('-').map(Number);
 return new Date(Date.UTC(year,month,1)).toISOString().slice(0,7);
}
export function reserveLabel(month:string){
 return Number(month.slice(5))+' 月預備貨';
}
