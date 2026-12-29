INSERT INTO freebyrd_agent_gateway_orchestration.agent_lane_grant(
  lane_grant_id, agent_principal_id, tenant_id, location_id, scope_kind, lane_code, issuer_ref,
  issuer_digest, effective_from_utc, grant_version, grant_state, grant_digest)
VALUES ($1,$2,$3,$4,'LOCATION',$5,$6,$7, clock_timestamp() - interval '1 hour', 1, 'ACTIVE', $8)
