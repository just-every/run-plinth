-- Only application admission has the verified Business. A raw audit insert
-- (including archive restore) has no relay authority. Prior assignments made
-- from the envelope alone cannot prove that identity. Preserve the feed cursor.
DROP TRIGGER agent_door_relay_audit_insert;
DELETE FROM agent_door_relay;

-- Carry only the people who acted. The live requests, their arguments, consent
-- and execution state remain in installation-local tables.
CREATE VIEW pl_approval_attribution AS
SELECT a.id,
  (SELECT json_group_array(person) FROM
    (SELECT DISTINCT mark.value->>'$.person' AS person FROM json_each(a.approvals) mark
     WHERE mark.value->>'$.person' IS NOT NULL)) AS people,
  (SELECT json_group_array(name) FROM
    (SELECT DISTINCT mark.value->>'$.name' AS name FROM json_each(a.approvals) mark
     WHERE mark.value->>'$.name' IS NOT NULL)) AS names
FROM agent_door_approvals a WHERE json_array_length(a.approvals)>0 AND a.saved->>'$.tombstone' IS NULL;

CREATE VIEW pl_audit_attribution AS
SELECT a.id,
  CASE WHEN approval.id IS NULL THEN a.row ELSE
    json_set(a.row,'$.approval.by',json(approval.people),'$.approval.names',json(approval.names)) END AS approval_row,
  review.marked_by AS reviewer, operator.display_name AS reviewer_name
FROM agent_door_audit a
LEFT JOIN pl_approval_attribution approval ON approval.id=a.row->>'$.approval.id'
LEFT JOIN agent_door_reviews review ON review.id=a.row->>'$.review.id' AND review.saved->>'$.tombstone' IS NULL
LEFT JOIN oa_operators operator ON operator.id=review.marked_by
WHERE a.row->>'$.tombstone' IS NULL;

CREATE VIEW pl_attributed_audit_rows AS
SELECT id, CASE WHEN reviewer IS NULL THEN approval_row ELSE
  json_set(approval_row,'$.review.by',reviewer,'$.review.name',reviewer_name) END AS row
FROM pl_audit_attribution;

-- Mark changes and audit finalization can arrive in either order. Refresh from
-- the live evidence within the writer's transaction. With no live request
-- (restored history), the projection preserves the recorded attribution.
CREATE INDEX pl_audit_approval ON agent_door_audit(json_extract(row,'$.approval.id'));
CREATE INDEX pl_audit_review ON agent_door_audit(json_extract(row,'$.review.id'));
CREATE TRIGGER pl_audit_approval_marks AFTER UPDATE OF approvals ON agent_door_approvals
BEGIN
  UPDATE agent_door_audit SET row=row WHERE json_extract(row,'$.approval.id')=NEW.id;
END;
CREATE TRIGGER pl_audit_review_mark AFTER UPDATE OF marked_by ON agent_door_reviews
BEGIN
  UPDATE agent_door_audit SET row=row WHERE json_extract(row,'$.review.id')=NEW.id;
END;
CREATE TRIGGER pl_audit_attribution_insert AFTER INSERT ON agent_door_audit
WHEN NEW.row->>'$.approval.id' IS NOT NULL OR NEW.row->>'$.review.id' IS NOT NULL
BEGIN
  UPDATE agent_door_audit SET row=p.row FROM pl_attributed_audit_rows p
    WHERE agent_door_audit.id=NEW.id AND p.id=NEW.id AND agent_door_audit.row<>p.row;
END;
CREATE TRIGGER pl_audit_attribution_update AFTER UPDATE OF row ON agent_door_audit
WHEN NEW.row->>'$.approval.id' IS NOT NULL OR NEW.row->>'$.review.id' IS NOT NULL
BEGIN
  UPDATE agent_door_audit SET row=p.row FROM pl_attributed_audit_rows p
    WHERE agent_door_audit.id=NEW.id AND p.id=NEW.id AND agent_door_audit.row<>p.row;
END;

UPDATE agent_door_audit SET row=row WHERE row->>'$.approval.id' IS NOT NULL OR row->>'$.review.id' IS NOT NULL;
