# Forge shared-knowledge backup

This orphan branch is an always-updated public backup of the shared knowledge
the Forge app already exposes from Supabase project `hqcvywujrygbnaowgwln`.
It is separate from `main` so GitHub Pages, CI, and gzip budgets stay untouched.

The GitHub Actions workflow `.github/workflows/supabase-backup.yml` on `main`
reads with the same public publishable key the Pages app ships. It never uses
`service_role` or a secret key. It commits here only when the exported bytes change.

## What is backed up

- `data/kb_anchors.ndjson` — every row of the public `kb_anchors` view (trusted shared facts, sources, licences, provenance, band, meaning).
- `data/kb_contributions_admitted.ndjson` — admitted shared facts from `kb_contributions_admitted` (no identities, signatures, or proofs).
- `data/sources.json` — distinct publishers / source URLs / licences derived from the anchors.
- `data/anchor_supersede_history.ndjson` — public `provenance.supersedes` records still present on live anchors.
- `data/*_digest.json` — the same count+digest RPCs the phone uses.
- `schema/migrations/` — the repo SQL migrations, so a restore can recreate tables, RLS, and public read views.
- `MANIFEST.json` — row counts and SHA-256 of every file. No export timestamp, so an unchanged database produces no new commit.

## What is not backed up

This public repository never stores user, auth, or private data: no emails, user ids,
sessions, vaults, profiles, `account_links`, `device_keys`, invites, roles, or `private.blobs`.

These shared tables exist in Postgres but are not exposed on the public REST API
(`kb` is not an exposed schema), and they currently hold 0 rows: `kb.facts`, `kb.rules`,
`kb.lexicon_concepts`, `kb.relations`, `kb.hypotheses`, `kb.corroborations`, `kb.conflicts`,
`kb.attributions`, `kb.receipts`, `kb.snapshots`, `kb.snapshot_revocations`.
Learned rules live on the device unless they are later admitted into those tables.

`kb.anchor_maintenance` (Athena supersede/retire audit) is revoked from `anon` and
`authenticated`. Backing it up would need a privileged key, which this workflow refuses.
Live anchors still carry `provenance.supersedes` for replacements that remain published.

## Restore

1. Create a Supabase project and apply every file in `schema/migrations/` in filename order.
2. Recreate the public read surface from those migrations (`public.kb_anchors`, digest RPCs,
   `kb_contributions_admitted`).
3. Load anchors. Map backup `id` to `kb.anchors.anchor_id`. Example with the service role
   on the NEW project only (never put that key in this repo):

```sql
-- after migrations, as postgres on the restore target
-- \copy is not required; insert from the NDJSON with any script that maps:
--   id -> anchor_id, and the remaining public columns onto kb.anchors.
```

4. Load admitted contributions only if you also restore the original signed rows from a
   private dump. The public RPC omits signatures, so this branch restores the readable
   fact text, not the writer proof.
5. Point the app at the restored project URL and publishable key.

Current counts: anchors=3121, admitted_contributions=0, sources=278, public_supersede_records=12.

## Near-live trigger (optional, not enabled)

A 15-minute schedule already keeps this branch current and keeps the free Supabase
project from pausing. To refresh within seconds of a new fact, Nic would add a
Database Webhook or Edge Function that POSTs GitHub `repository_dispatch` with
`event_type=supabase-backup`. That caller needs a GitHub token stored in Supabase.
This repo does not add that token.

Manual refresh: Actions → Supabase backup → Run workflow.
