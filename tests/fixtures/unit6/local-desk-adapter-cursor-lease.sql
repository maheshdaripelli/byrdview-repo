UPDATE freebyrd_provider_adapters.adapter_read_cursor
   SET lease_expires_at_utc = clock_timestamp() + interval '1 day'
 WHERE adapter_read_cursor_id = $1
 RETURNING next_sequence, expected_version
