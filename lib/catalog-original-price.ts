// Prices in storage are net of tax. Keep listed_price for inventory and recipe costs.
type Quote={
 listed_price:number|null;listed_purchase_date?:string|null;
 purchase_history?:{date:string;price:number;base?:number;live:boolean}[];
 pricePending?:boolean;
};
export function catalogOriginalPrice(row:Quote){
 if(row.pricePending)return null;
 const point=row.purchase_history?.[0];
 if(point?.base!=null&&Number.isFinite(point.base)&&point.base>=point.price&&
    (!row.listed_purchase_date||point.date>=row.listed_purchase_date)&&
    (point.live||point.date!==row.listed_purchase_date||point.price===row.listed_price))return point.base;
 return row.listed_price;
}
