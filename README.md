# FreeByrd Backend — Baseline 1 Synthetic Foundation

**Status:** limited local/test-only source scaffold under effective Work Order V1.0 / CR-01. No Unit 2–4 behavior, provider SDK/credential/live integration, real data, cloud, migration application, activation, pilot, production or readiness claim exists here.

## Run only in the accepted local toolchain

```bash
source "$HOME/.nvm/nvm.sh" && nvm use 24.21.0
pnpm install --frozen-lockfile
pnpm verify:baseline
```

The integration suite uses the exact local Docker images. In this sandbox, invoke it under `sg docker -c '...'` until a fresh login applies the Docker group. This is local synthetic test execution only.

## Authority boundary

`packages/contracts` defines only a provider-neutral identity verification port and scoped result facts. Authentication facts never establish FreeByrd authorization. PostgreSQL-authoritative principal, tenant, location, membership, role, permission, delegation, F0/F1/F2/RED and action decisions remain outside Baseline 1 product behavior.
# byrdview-repo
