import test from 'node:test';
import assert from 'node:assert/strict';
import {galleryRange,byUploadDay,taipeiDay} from '../lib/receipt-gallery.ts';
test('Taipei upload date is independent of accounting, supplier and device time zone',()=>{
 const photos=['2026-12-31T16:00:00Z','2026-12-31T15:59:59Z'].map(uploaded=>({uploaded,receipt_date:null}));
 assert.deepEqual(byUploadDay(photos),[['2027-01-01',[photos[0]]],['2026-12-31',[photos[1]]]]);
 const today=taipeiDay(Date.parse(photos[0].uploaded));
 assert.deepEqual(galleryRange('昨天','',today),{p_from:'2026-12-31',p_until:'2027-01-01'});
 assert.deepEqual(galleryRange('本月','','2026-12-31'),{p_from:'2026-12-01',p_until:'2027-01-01'});
 assert.deepEqual(galleryRange('自訂日期','2028-02-29'),{p_from:'2028-02-29',p_until:'2028-03-01'});
});
