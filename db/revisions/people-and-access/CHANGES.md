# Changes added for accounts

Sealed files under `db/migrations` were not edited. These objects were added beside them.

## Businesses and stores (`freebyrd_tenant_location`)

- Table `business_profile`: the company name for a tenant.
- Table `store_profile`: the store name, city, and slug for a location.
- Function `onboard_store_v1`: an operator opens one store and receives that store's access scope. Writes one audit event `STORE_ONBOARDED` through the audit trail.

## People and their access scope (`freebyrd_identity_scope`)

- Table `account`: email, display name, password verifier, and kind `OPERATOR` or `STAFF`. One row per person. Email is unique.
- Function `register_operator_v1`: creates the business, the person, tenant-wide access, and the operator account. Writes audit event `PERSON_REGISTERED`.
- Function `register_staff_v1`: an operator adds a person to one store. Writes audit event `STAFF_REGISTERED`.
- Function `lookup_login_v1`: finds the person by email and the store they can open. The password check stays in the application.

## Duty console wiring

The console calls those functions. It does not insert into the sealed tables itself.

- `register_operator_v1` from `POST /api/register`
- `onboard_store_v1` from `POST /api/onboarding/store`, then the same store row the duty console already uses, in one transaction
- `register_staff_v1` from `POST /api/users`
- `lookup_login_v1` from `POST /api/session`; the password check stays in the application
- The session cookie now carries the business, the person, the store, and whether they are the operator

## Desks on one simulated camera event

- Provider connections: `register_provider_connection_v1` binds the opened store to a local synthetic camera connection.
- Provider adapters: a simulated camera body is recorded only after `record_adapter_inbound_verification_v1` and `submit_adapter_read_result_v1`. The mapping revision and the read cursor have no issuance port, so those two statements live in `tests/fixtures/unit6` and the console applies them on the local database.
- Event intake: that submit is what stores the raw delivery. The duty console then keeps one unverified shadow issue for that lineage.
- FreeByrd agents: Customer Service asks the Virtual GM with `create_structured_decision_request_v1`. The request stays pending. It is not a refund and not a completed action. The two desk identities have no issuance port, so their statements live in `tests/fixtures/unit7` and the console applies them on the local database.
- The Virtual GM does not record a credit. The customer can talk. The laundry operator can acknowledge an issue, and that acknowledgement is not a verified outcome.
- Startup reads `byrdview.camera_binding`. A bound store is reported as following Provider adapters. If a local superuser created that table, startup gives it to the duty login before the count.

## Closed practice doors

- `POST /api/events`, `POST /api/faults`, and `POST /api/ingress/events/:slug` return `EVENT_INTAKE_REQUIRED`. They do not write a duty-console issue.
- A simulated camera delivery enters Provider adapters, then Event intake, when that port is open on this database. On a deployed database the port is closed, and the signed-in camera desk still stores the sighting as one unverified issue.

## Local port entry

- `localPortPool` opens the laptop superuser only when `BYRDVIEW_ENV=local`. Each port call then uses `SET SESSION AUTHORIZATION` to the grantee role. Outside local, that pool is absent.
- The Customer Service and Virtual GM rows are fixture statements the console applies because FreeByrd agents has no port that issues an agent.

## Startup install

The duty console's own tables do not include these functions. On startup, after the duty schema is ready, the console installs them when `register_operator_v1` is missing. That install first applies the four Unit 2 migrations these functions call, then this revision. The database login does not need to be a superuser. It owns the account functions. Sign-in reads `account.location_id` instead of the sealed scope table, because that table hides a store until the store is already known. The sealed migration directory is not edited.

## Not changed

- Event intake, Provider adapters, and Provider connections. The camera webhook stays the simulated sender.
- FreeByrd actions. Registration does not dispatch a physical action.
- FreeByrd agents. The sealed migration was not edited. The desk rows are the local fixture, not a new issuance port.
