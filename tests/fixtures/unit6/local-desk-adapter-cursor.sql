INSERT INTO freebyrd_provider_adapters.adapter_read_cursor(
  adapter_read_cursor_id, provider_connection_id, adapter_mapping_revision_id, tenant_id,
  location_id, cursor_partition_code, next_sequence, lease_generation, lease_token_hash,
  lease_expires_at_utc, cursor_state, expected_version)
VALUES ($1,$2,$3,$4,$5,'SYNTHETIC_PARTITION',0,1,$6,
  clock_timestamp() + interval '10 years','UNINITIALIZED',1)
