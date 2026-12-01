CREATE TABLE pl_person_language (
 operator_id TEXT PRIMARY KEY REFERENCES oa_operators(id) ON DELETE CASCADE,
 language TEXT NOT NULL CHECK(language IN ('en', 'es'))
);
