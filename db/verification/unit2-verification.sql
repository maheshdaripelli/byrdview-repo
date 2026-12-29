-- Unit 2 local/test verification recipe. Execute only in a disposable synthetic PostgreSQL 17 container after all four migrations.
-- Output is machine-readable through the ordered result sets; apps/migration verifyUnit2DatabaseSchema exports the same catalog dimensions as JSON.
-- control
SELECT migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
FROM freebyrd_control.unit2_migration_metadata ORDER BY migration_id;
SELECT id,name,run_on FROM public.freebyrd_unit2_migrations ORDER BY id;
-- scope / RLS / role privileges
SELECT n.nspname AS schema_name,c.relname AS table_name,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') AND c.relkind='r'
ORDER BY n.nspname,c.relname;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery')
ORDER BY schemaname,tablename,policyname;
SELECT rolname,rolbypassrls,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication
FROM pg_roles WHERE rolname LIKE 'fb_%' ORDER BY rolname;
SELECT grantee,table_schema,table_name,privilege_type FROM information_schema.role_table_grants
WHERE grantee LIKE 'fb_%' AND table_schema LIKE 'freebyrd_%' ORDER BY grantee,table_schema,table_name,privilege_type;
-- complete canonical constraints, indexes, and relationships
SELECT n.nspname AS schema_name,c.relname AS table_name,con.conname,pg_get_constraintdef(con.oid) AS constraint_definition
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery')
ORDER BY n.nspname,c.relname,con.conname;
SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes
WHERE schemaname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY schemaname,tablename,indexname;
SELECT n.nspname AS schema_name,p.proname,p.prosecdef,p.proconfig,has_function_privilege('public',p.oid,'EXECUTE') AS public_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('freebyrd_evidence_audit','freebyrd_action_ledger_delivery') ORDER BY n.nspname,p.proname;
SELECT n.nspname,c.relname,d.description AS table_comment
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_description d ON d.objoid=c.oid AND d.objsubid=0
WHERE n.nspname IN ('freebyrd_tenant_location','freebyrd_identity_scope','freebyrd_evidence_audit','freebyrd_action_ledger_delivery') AND c.relkind='r'
ORDER BY n.nspname,c.relname;
