-- The original backfill and live admissions used the same membership format.
-- Neither an audit timestamp nor the current envelope proves its original Business.
-- Keep every audit and the monotonic feed cursor; start membership at this upgrade.
DELETE FROM agent_door_relay;

-- Executions inherit the parent's membership. A replay can refer to its
-- original decision only within the same Business. Neither can revive history.
DROP TRIGGER agent_door_relay_audit_insert;
CREATE TRIGGER agent_door_relay_audit_insert AFTER INSERT ON agent_door_audit
WHEN json_extract(NEW.row,'$.door')='mcp' AND json_extract(NEW.row,'$.consent') IS NOT NULL
BEGIN
  INSERT INTO agent_door_relay(decision_id,business)
    SELECT NEW.id,business FROM (
      SELECT CASE WHEN json_extract(NEW.row,'$.decision_id') IS NOT NULL THEN
        (SELECT business FROM agent_door_relay WHERE decision_id=json_extract(NEW.row,'$.decision_id'))
      ELSE (SELECT json_extract(envelope,'$.business') FROM agent_door_state WHERE id=1)
      END AS business
    ) AS business_at_insert
    WHERE business IS NOT NULL AND (json_extract(NEW.row,'$.replay_of') IS NULL OR EXISTS (
      SELECT 1 FROM agent_door_relay original
      WHERE original.decision_id=json_extract(NEW.row,'$.replay_of') AND original.business=business_at_insert.business
    ));
END;

-- Only insertion can establish membership. Finishing or erasing an audit moves
-- its existing feed entry forward without enrolling a previously local decision.
DROP TRIGGER agent_door_relay_audit_update;
CREATE TRIGGER agent_door_relay_audit_update AFTER UPDATE ON agent_door_audit
WHEN EXISTS (SELECT 1 FROM agent_door_relay WHERE decision_id=NEW.id)
BEGIN
  DELETE FROM agent_door_relay WHERE decision_id=NEW.id
    AND ((json_extract(NEW.row,'$.decision_id') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM agent_door_relay parent
      WHERE parent.decision_id=json_extract(NEW.row,'$.decision_id') AND parent.business=agent_door_relay.business))
    OR (json_extract(NEW.row,'$.replay_of') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM agent_door_relay original
      WHERE original.decision_id=json_extract(NEW.row,'$.replay_of') AND original.business=agent_door_relay.business)));
  INSERT INTO agent_door_relay(decision_id,business)
    SELECT decision_id,business FROM agent_door_relay WHERE decision_id=NEW.id
    ORDER BY sequence DESC LIMIT 1;
  DELETE FROM agent_door_relay WHERE decision_id=NEW.id
    AND sequence < (SELECT MAX(sequence) FROM agent_door_relay WHERE decision_id=NEW.id);
END;
