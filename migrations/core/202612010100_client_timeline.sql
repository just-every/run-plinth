CREATE TABLE pl_timeline_replies (
 sequence INTEGER PRIMARY KEY,
 id TEXT NOT NULL UNIQUE,
 job_id TEXT NOT NULL REFERENCES pl_jobs(id) ON DELETE CASCADE,
 record_kind TEXT NOT NULL CHECK(record_kind IN ('diary', 'selection', 'invoice')),
 record_id TEXT NOT NULL,
 author TEXT NOT NULL,
 audience_role TEXT NOT NULL CHECK(audience_role IN ('builder', 'client')),
 created_at TEXT NOT NULL,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000)
);
CREATE INDEX pl_timeline_replies_job ON pl_timeline_replies(job_id);
