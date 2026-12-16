export const SUPPLIER_CATEGORIES = ['食材', '蔬果類', '酒水', '耗材', '設備', '其他'] as const;
export type SupplierCategory = string;
export function supplierCategory(value?: string | null): SupplierCategory {
  if(value==='調料')return '食材';
  if(value==='酒類')return '酒水';
  return value&&value!=='待分類'&&value.length<=30?value.trim():'';
}
export function supplierCategoryTone(value?: string | null) {
  const category=supplierCategory(value);
  return category==='食材'||category==='蔬果類'?'food':category==='耗材'?'supply':category==='酒水'?'drink':'unknown';
}
