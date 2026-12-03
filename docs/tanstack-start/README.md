# TanStack Start migration

TanStack Start owns the application and deployment build in this checkout.
See [architecture](../ARCHITECTURE.md), [production setup](../PRODUCTION_SETUP.md),
[staging setup](../STAGING_SETUP.md) and [CI](../CI.md) for current workflows.
Production deployment runs after successful main-push CI; manual retries remain
available. Historical cutover checklists are not instructions to merge old PRs
or enable a production gate.

The remaining migration obligation is old-client compatibility. Keep the HTTP
adapters and rollback assets until the [retirement conditions](release.md#compatibility-window)
are evidenced. Archived checkpoints do not establish the last time legacy HTML
was served or prove the absence of supported legacy mutation traffic.

- [Release, rollback and compatibility rules](release.md): current contract.
- Generated operation adapters: `frontend/scripts/generate-operations.ts`
  writes the `/api` routes and web server functions; CI runs it with `--check`.
