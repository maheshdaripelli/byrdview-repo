INSERT INTO freebyrd_agent_gateway_orchestration.agent_redaction_policy(
  redaction_policy_id, policy_version, tenant_id, location_id, scope_kind, allowed_field_codes,
  field_code_set_digest, classification_ceiling, purpose_code, effective_from_utc, evidence_digest,
  redaction_policy_digest)
VALUES ($1,1,$2,$3,'LOCATION',$4,$5,'RESTRICTED','U7_SYNTHETIC_PURPOSE',
  clock_timestamp() - interval '1 hour', $6, $7)
