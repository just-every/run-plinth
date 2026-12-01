-- Leads are private company records. A converted lead follows its job's erasure.
CREATE TABLE pl_leads (
 id TEXT PRIMARY KEY NOT NULL,
 version INTEGER NOT NULL CHECK(version > 0),
 estimator_id TEXT,
 job_id TEXT UNIQUE REFERENCES pl_jobs(id) ON DELETE CASCADE,
 data TEXT NOT NULL CHECK(COALESCE(
  json_valid(data)
  AND json_extract(data,'$.id') = id
  AND json_extract(data,'$.version') = version
  AND json_extract(data,'$.estimator_id') IS estimator_id
  AND json_extract(data,'$.job_id') IS job_id,
  0
 ))
);
CREATE INDEX pl_leads_estimator ON pl_leads(estimator_id);
