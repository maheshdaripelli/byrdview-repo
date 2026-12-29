INSERT INTO freebyrd_agent_gateway_orchestration.agent_contract_grant(
  contract_grant_id, agent_principal_id, lane_grant_id, tenant_id, location_id, scope_kind,
  contract_name, contract_version, operation, object_type, object_key, purpose_code, issuer_ref,
  issuer_digest, effective_from_utc, grant_version, grant_state, grant_digest)
VALUES ($1,$2,$3,$4,$5,'LOCATION',$6,'1',$7,$8,$9,'U7_SYNTHETIC_PURPOSE',$10,$11,
  clock_timestamp() - interval '1 hour', 1, 'ACTIVE', $12)
