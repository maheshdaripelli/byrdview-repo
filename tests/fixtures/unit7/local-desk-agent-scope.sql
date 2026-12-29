INSERT INTO freebyrd_agent_gateway_orchestration.agent_data_scope(
  data_scope_id, agent_principal_id, contract_grant_id, tenant_id, location_id, scope_kind,
  max_classification, purpose_code, redaction_policy_id, redaction_policy_digest, issuer_ref,
  issuer_digest, effective_from_utc, grant_version, grant_state, grant_digest)
VALUES ($1,$2,$3,$4,$5,'LOCATION','RESTRICTED','U7_SYNTHETIC_PURPOSE',$6,$7,$8,$9,
  clock_timestamp() - interval '1 hour', 1, 'ACTIVE', $10)
