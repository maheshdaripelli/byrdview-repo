-- Unit 4 local/test verification recipe. Execute only in a disposable synthetic PostgreSQL 17.11 database after
-- the role fixtures, Unit 2, Unit 3, M107 and M201-M205. Metadata-only (no table data); apps/migration/src/unit4.ts
-- verifyUnit4DatabaseCatalog asserts the same dimensions and exportUnit4Catalog emits the normalized pre/post export.

-- m107
SELECT name FROM public.freebyrd_unit3_additive_migrations ORDER BY id;
SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig, p.pronargdefaults,
  has_function_privilege('public',p.oid,'EXECUTE') AS public_execute,
  has_function_privilege('fb_action_ledger_delivery_definer',p.oid,'EXECUTE') AS u4_definer_execute,
  has_function_privilege('fb_api_runtime',p.oid,'EXECUTE') AS api_execute,
  has_function_privilege('fb_worker_runtime',p.oid,'EXECUTE') AS worker_execute,
  has_function_privilege('fb_provider_action_runtime',p.oid,'EXECUTE') AS provider_execute,
  has_function_privilege('fb_verification',p.oid,'EXECUTE') AS verification_execute
FROM pg_proc p
WHERE p.oid='freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)'::regprocedure;

-- action-root / lifecycle / delivery-recovery / receipt-result-reconciliation
SELECT id,name,run_on FROM public.freebyrd_unit4_migrations ORDER BY id;
SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
FROM freebyrd_control.unit4_migration_metadata ORDER BY migration_id;
SELECT n.nspname AS schema_name,c.relname AS table_name,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,
  obj_description(c.oid,'pg_class') AS table_comment
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='freebyrd_action_ledger_delivery' AND c.relkind='r'
  AND c.relname NOT IN ('normalized_consequence','action_reservation','canonical_event_outbox')
ORDER BY c.relname;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='freebyrd_action_ledger_delivery' AND tablename NOT IN ('normalized_consequence','action_reservation','canonical_event_outbox')
ORDER BY tablename,policyname;
SELECT c.relname AS table_name,con.conname,pg_get_constraintdef(con.oid) AS constraint_definition
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='freebyrd_action_ledger_delivery' AND c.relname NOT IN ('normalized_consequence','action_reservation','canonical_event_outbox')
ORDER BY c.relname,con.conname;
SELECT state_code,is_lane_open,is_terminal,truth_class FROM freebyrd_action_ledger_delivery.action_state_catalog ORDER BY state_code;

-- acl-ports
SELECT rolname,rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
FROM pg_roles WHERE rolname='fb_action_ledger_delivery_definer';
SELECT parent.rolname AS parent_role,member.rolname AS member_role,m.admin_option,m.inherit_option,m.set_option
FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
WHERE parent.rolname='fb_action_ledger_delivery_definer' OR member.rolname='fb_action_ledger_delivery_definer';
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS identity_arguments,pg_get_function_result(p.oid) AS result,
  pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,p.pronargs,p.pronargdefaults,
  has_function_privilege('public',p.oid,'EXECUTE') AS public_execute,
  has_function_privilege('fb_api_runtime',p.oid,'EXECUTE') AS api_execute,
  has_function_privilege('fb_worker_runtime',p.oid,'EXECUTE') AS worker_execute,
  has_function_privilege('fb_provider_action_runtime',p.oid,'EXECUTE') AS provider_execute,
  has_function_privilege('fb_verification',p.oid,'EXECUTE') AS verification_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='freebyrd_action_ledger_delivery' AND pg_get_userbyid(p.proowner)='fb_action_ledger_delivery_definer'
ORDER BY p.proname;
SELECT n.nspname,has_schema_privilege('fb_action_ledger_delivery_definer',n.oid,'USAGE') AS definer_usage,
  has_schema_privilege('fb_action_ledger_delivery_definer',n.oid,'CREATE') AS definer_create
FROM pg_namespace n WHERE n.nspname LIKE 'freebyrd\_%' ESCAPE '\' ORDER BY n.nspname;
SELECT
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.require_uuid_setting(text)','EXECUTE') AS require_uuid_setting,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.optional_location_id()','EXECUTE') AS optional_location_id,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_scope_context(text)','EXECUTE') AS assert_scope_context,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.visible_location_for_context(uuid,uuid)','EXECUTE') AS visible_location_for_context,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_visible_location(uuid,uuid)','EXECUTE') AS assert_visible_location,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_visible_principal(uuid,uuid)','EXECUTE') AS assert_visible_principal,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)','EXECUTE') AS append_audit_event,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_evidence_audit.verify_audit_chain(uuid)','EXECUTE') AS verify_audit_chain,
  has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text)','EXECUTE') AS reserve_synthetic_action;
SELECT grantee,table_schema,table_name,privilege_type,is_grantable FROM information_schema.role_table_grants
WHERE grantee IN ('fb_action_ledger_delivery_definer','fb_api_runtime','fb_worker_runtime','fb_provider_action_runtime','fb_verification')
  AND table_schema='freebyrd_action_ledger_delivery'
ORDER BY grantee,table_name,privilege_type;

-- section6 (Architecture §6 items 7 and 9)
SELECT capability_profile_code,health_state,installed_by FROM freebyrd_action_ledger_delivery.action_local_simulator_fixture;
SELECT a.attname FROM pg_attribute a
WHERE a.attrelid=(SELECT typrelid FROM pg_type WHERE oid='freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1'::regtype)
  AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum;
SELECT n.nspname,c.relname,t.tgisinternal,p.proname AS trigger_function,con.contype,con.conname,cc.relname AS constraint_relname
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
LEFT JOIN pg_constraint con ON con.oid=t.tgconstraint LEFT JOIN pg_class cc ON cc.oid=con.conrelid
WHERE n.nspname LIKE 'freebyrd\_%' ESCAPE '\' ORDER BY 1,2,6,4;
