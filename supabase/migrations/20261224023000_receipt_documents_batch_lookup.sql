-- Both inbox page counts include legacy documents with no content hash.
set local lock_timeout = '2s';
create index if not exists receipt_documents_batch_lookup_idx on public.receipt_documents(batch_id);
