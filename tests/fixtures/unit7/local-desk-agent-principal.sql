INSERT INTO freebyrd_agent_gateway_orchestration.agent_principal(
  agent_principal_id, tenant_id, location_id, scope_kind, external_identity_digest, lane_code,
  principal_contract_version, configuration_basis_ref, configuration_digest, principal_state, state_version)
VALUES ($1,$2,$3,'LOCATION',$4,$5,'1',$6,$7,'ACTIVE',1)
