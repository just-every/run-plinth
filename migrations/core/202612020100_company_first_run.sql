-- The installer publishes one client portal profile. Native owner bootstrap
-- and manual owner confirmation keep their own records.
CREATE TABLE pl_company_first_run (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  data TEXT NOT NULL CHECK(json_valid(data))
);
