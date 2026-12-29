INSERT INTO freebyrd_provider_adapters.adapter_mapping_revision(
  adapter_mapping_revision_id, provider_connection_id, tenant_id, location_id, scope_kind,
  adapter_contract_version, inbound_schema_version, canonical_u5_mapping_ref,
  canonical_u5_mapping_digest, mapping_digest, mapping_status, effective_from_utc, approval_basis_ref)
VALUES ($1,$2,$3,$4,'LOCATION','1',$5,$6,$7,$8,'LOCAL_SYNTHETIC_ONLY',
  clock_timestamp() - interval '1 minute', $9)
