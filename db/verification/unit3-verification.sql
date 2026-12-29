-- Unit 3 S3 catalog verifier reference (executed through the TypeScript catalog exporter).
-- Required: six applied names, frozen 101–103 hashes, M104 four API identities, M105 one API identity, M106 two platform identities, FORCE RLS, no PUBLIC execution, exact runtime-only grants, and no Unit 2 ACL delta.
SELECT name FROM public.freebyrd_unit3_migrations ORDER BY id;
SELECT migration_id,module_owner FROM freebyrd_control.unit3_migration_metadata ORDER BY migration_id;
