-- Import workbooks: private Supabase Storage bucket for Atlas / Rates .xlsx uploads.
-- Files are accessed only via the Studio API (service_role).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'import-workbooks',
  'import-workbooks',
  false,
  20971520,
  ARRAY[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- No anon/authenticated policies — Studio uploads/downloads use service_role.
