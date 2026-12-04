-- v0.1.1 recorded the mark and then emitted review.flagged with its own clock
-- read. Earlier flags, even by the same person, belong to earlier marks.
WITH flags AS (
  SELECT event, substr(uri, instr(uri, '://') + 3) AS host_path
  FROM agent_door_events
  WHERE event->>'$.type' = 'review.flagged' AND event->>'$.actor.kind' = 'person'
    AND event->>'$.tombstone' IS NULL AND uri = event->>'$.uri'
    AND (uri GLOB 'https://*/*' OR uri GLOB 'http://*/*')
), paths AS (
  SELECT event, substr(host_path, instr(host_path, '/')) AS path FROM flags
), matching AS (
  SELECT r.id, f.event->>'$.actor.person.name' AS name
  FROM paths f JOIN agent_door_reviews r
    ON r.id = substr(f.path, length('/agents/reviews/') + 1)
    AND f.event->>'$.decision_id' = r.saved->>'$.decision_id'
    AND f.event->>'$.actor.person.id' = r.marked_by
    AND julianday(f.event->>'$.at') >= julianday(r.marked_at)
  WHERE f.path GLOB '/agents/reviews/*' AND r.state = 'flagged' AND r.saved->>'$.tombstone' IS NULL
    AND NOT EXISTS (SELECT 1 FROM agent_door_audit a
      WHERE a.id = r.saved->>'$.decision_id' AND a.row->>'$.tombstone' IS NOT NULL)
  GROUP BY r.id
  HAVING count(*) = 1 AND json_type(f.event, '$.actor.person.name') = 'text'
    AND trim(f.event->>'$.actor.person.name') <> ''
)
UPDATE agent_door_reviews SET saved = json_set(saved, '$.marked_name', matching.name)
FROM matching WHERE agent_door_reviews.id = matching.id;

-- New marks save the acting person's name with the mark. Audit finalization
-- and later writes can project it without reading a mutable operator profile.
DROP VIEW pl_audit_attribution;
CREATE VIEW pl_audit_attribution AS
SELECT a.id,
  CASE WHEN approval.id IS NULL THEN a.row ELSE
    json_set(a.row,'$.approval.by',json(approval.people),'$.approval.names',json(approval.names)) END AS approval_row,
  review.marked_by AS reviewer, review.saved->>'$.marked_name' AS reviewer_name
FROM agent_door_audit a
LEFT JOIN pl_approval_attribution approval ON approval.id=a.row->>'$.approval.id'
LEFT JOIN agent_door_reviews review ON review.id=a.row->>'$.review.id' AND review.saved->>'$.tombstone' IS NULL
WHERE a.row->>'$.tombstone' IS NULL;

-- Repair existing projections in place, including a profile-derived name for
-- which the historical record supplies only the reviewer's ID.
UPDATE agent_door_audit SET row=p.row FROM pl_attributed_audit_rows p
WHERE agent_door_audit.id=p.id AND agent_door_audit.row->>'$.review.id' IS NOT NULL
  AND agent_door_audit.row<>p.row;
