# MAD-235 isolated staging workspace

Verified checkout: `drakeg/paperclip`, `master`, commit `d3febbd066d473a19a2a900f2f2544f7e7105872`.
Workspace: `paperclip-fork-staging/`. This is separate from production and MAD-166.

## Start and health check

Install the repository's pinned dependencies first (`pnpm install --frozen-lockfile`), then run:

```bash
./scripts/staging-start.sh
curl -fsS http://127.0.0.1:3101/api/health
```

The launcher binds `127.0.0.1:3101` and stores all instance data in `../paperclip-fork-staging-data` (override with `PAPERCLIP_STAGING_DATA_DIR`). The health endpoint is `/api/health`.

## Execution disabled

The launcher exports `PAPERCLIP_RUNNER_API_TOOLS_ENABLED=false`, which disables the native runner API escape hatch, and explicitly unsets provider credentials. This is the staging safety boundary; do not add provider credentials or agent adapters to this profile. A process inspection proof is:

```bash
tr '\0' '\n' < /proc/$(pgrep -f 'server/src/index.ts' | head -1)/environ | rg 'PAPERCLIP_RUNNER_API_TOOLS_ENABLED|OPENAI_API_KEY|ANTHROPIC_API_KEY'
```

Expected output contains `PAPERCLIP_RUNNER_API_TOOLS_ENABLED=false` and no non-empty provider key.

## Backup and restore

Stop staging before a consistent snapshot. Then:

```bash
archive="$(./scripts/staging-backup.sh)"
sha256sum -c "$archive.sha256"
./scripts/staging-restore.sh "$archive"
```

Backup archives are written to `../paperclip-fork-staging-backups` and include only the isolated staging data directory. Restore is destructive to that staging data directory only; it does not touch the checkout, production, or MAD-166.

## Constraints

This workspace has no paid dependencies or external deployment. The first start requires the repository's normal dependency install and may require the host's existing pnpm cache. No production database, production credentials, or provider API keys are used.
