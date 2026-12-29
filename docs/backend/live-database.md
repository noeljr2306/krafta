# Moving the live database to migrations

Do this once, by hand, for the deployed database. It was built with `prisma db push`, so Prisma must first be told that the baseline is already there. New databases need only `npm run db:migrate`.

## Read first
- **The web release from before this change stops working once step 5 has run.** `applicationStatus` and `escrowStatus` become enums, which its Prisma client cannot read. Deploy the new web version straight after, and expect errors in between.
- **Never run an older build after step 5.** Its `prisma db push` could drop the new tables and columns. This includes redeploys, rollbacks and preview builds that use this database.
- To go back, restore the backup from step 1, then redeploy the old release.

## Steps

Run from `apps/api`, on the `backend` branch, after `npm install`.

**0. Stop other deployments.** Pause automatic deployments for the web project, or make sure nothing is pushed until step 6.

Then prepare the hosting settings, because the web app moved to `apps/web`. Until this is done, the deployment in step 6 fails, and the old release no longer works by then. In the Vercel project:

- Set **Root Directory** to `apps/web`. The current deployment keeps running; the setting applies to new ones.
- Turn on **Include files outside the root directory in the Build Step**. The build reads `apps/api/prisma/schema.prisma` and the root `package-lock.json`.
- Check that `krafta_DATABASE_URL` is set. The app now refuses to start without it.
- Make a preview deployment of `backend` whose `krafta_DATABASE_URL` is a different database that already has the migrations. Do not continue until it builds and its pages load.

**1. Set the connection and take a backup.** Use the direct connection, not a pooled one. A variable set in the shell takes priority over `apps/api/.env`. `read -rs` keeps the URL out of the shell history.

```bash
read -rs DATABASE_URL && export DATABASE_URL
pg_dump "$DATABASE_URL" --format=custom --file="$HOME/krafta-before-migrations.dump"
pg_restore --list "$HOME/krafta-before-migrations.dump" | head
```

The backup holds personal data. Keep it private, and delete it when it is no longer needed.

**2. Check that the live schema matches the baseline.** This only reads.

```bash
git show 38ea1ca:apps/web/prisma/schema.prisma > /tmp/krafta-baseline.prisma
npx prisma migrate diff --exit-code --from-url "$DATABASE_URL" --to-schema-datamodel /tmp/krafta-baseline.prisma
```

It must print `No difference detected`. If not, stop and resolve the difference first.

**3. Check the text values that become enums.** This only reads.

```bash
psql "$DATABASE_URL" -c 'SELECT "applicationStatus", count(*) FROM "Technician" GROUP BY 1' \
                     -c 'SELECT "escrowStatus", count(*) FROM "Booking" GROUP BY 1'
```

Allowed: `PENDING`, `APPROVED`, `REJECTED` or empty for the first; `NONE`, `HELD`, `DISPUTED`, `RELEASED`, `REFUNDED` or empty for the second. Correct anything else before continuing.

**4. Mark the baseline as applied.** This records it without running it.

```bash
npx prisma migrate resolve --applied 20261223090000_baseline
```

**5. Apply the new migrations.**

```bash
npx prisma migrate deploy
npx prisma migrate status
```

If a migration fails, the database keeps its old schema. Fix the cause, run `npx prisma migrate resolve --rolled-back <migration name>`, and repeat this step.

**6. Deploy the new web version**, then turn automatic deployments back on. Web builds no longer change the database, so run `npx prisma migrate deploy` before deploying any later version that adds a migration.

**7. Preview the data conversion.** Without `--apply` it only reads and takes no locks, so the site keeps working.

```bash
npm run db:convert -- technicians emails bookings --confirm-host <database host>
unset DATABASE_URL
```

Review the exceptions, but do not apply yet.

## When to apply the conversion

| Step | Apply | Why not earlier |
|---|---|---|
| `technicians` | At the phase 2 switch | `DRAFT` professionals have no way to submit in the old app |
| `emails` | At the phase 2 switch | The old login matches capitals exactly |
| `bookings` | At the phase 3 switch, before the API takes payments | The old app does not write ledger entries |

After applying `bookings`, run `npm run ledger:check -- --confirm-host <database host>`. It must report only the bookings that the conversion listed as exceptions. Correct those before setting `AUTO_RELEASE_ENABLED=true`.

Existing ID documents also move to the bucket at the phase 2 switch: see [id-documents.md](id-documents.md).

Stop writes from the old app first. Take a backup, do a dry run, then add `--apply`. Applying blocks other writes until it finishes, and gives up if it cannot start within 10 seconds. Apply `technicians` before the API accepts any changes to profiles.

Running a step again is safe. `emails` and `bookings` only touch rows that still need it, so repeat them after correcting an exception. `technicians` is applied once and then skipped, because the old columns do not show what the API has decided since. An `AuditLog` row with the action `data.converted` records this. If the switch is undone and the old app has made changes, delete that row before converting again.
