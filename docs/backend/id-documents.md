# ID documents

Professionals upload a government ID so that an admin can verify them. Files are in a private S3-compatible bucket. Only an admin can open one, through a signed URL that lasts 5 minutes. Every link issued is recorded in the audit log.

## Bucket settings

- Block all public access. The API's key needs only read, write and delete on this bucket.
- Turn on encryption at rest.
- Leave versioning off, or expire old versions within 30 days. Otherwise a deleted ID is still there.

## Retention rule

| Situation | Delete the ID |
|---|---|
| Replaced by a new upload | Immediately |
| Never submitted | 90 days after upload |
| Rejected and not submitted again | 90 days after the rejection, or after a later upload |
| Waiting for review, or approved | Kept while the account is active |
| Account deactivated | 12 months after deactivation, to cover disputes and fraud claims |
| Copies in backups | Within 30 days of the original's deletion |

- Audit rows are kept. They never contain the file, its key or a link.
- These periods still need checking against Nigerian data protection law.
- Replaced files are always deleted automatically. A job in the API does the rest every hour, **only when `ID_RETENTION_ENABLED=true`**. It is off by default. Backups are not covered: set their lifetime at the host.
- Each deletion is recorded in the audit log as `technician.id_document_deleted`, with the reason. If the file store fails, nothing changes and the next run tries again.
- The profile keeps its status. A professional who comes back must upload a new ID before submitting. One who was approved stays approved if their account is reactivated.
- The upload time was not recorded before the `id_document_retention` migration. Older files count from the day it ran, and moved base64 IDs from the day they moved. The old app did not record rejections, so those count from the upload.
- The job does not see base64 IDs that were never moved.

After a failed upload the API also deletes the new file, in case the store saved it. If the API cannot delete a replaced or failed file, it logs an error with the key and `Delete it by hand`.

## Moving existing base64 IDs

The old app stored IDs as text in `Technician.idDocument`. Move them once, at the phase 2 switch: **the old admin page reads that column and cannot show an ID that has been moved.**

1. Stop writes from the old app and take a database backup.
2. Set `DATABASE_URL` (the direct connection) and the `S3_*` variables of the real bucket in the shell. Use `read -rs` for the secrets, as in [live-database.md](live-database.md).
3. Do a dry run. It reads the database and does not contact the bucket:

   ```bash
   npm run ids:move -- --confirm-host <database host> --confirm-host <bucket host>
   ```
4. Check the exceptions, then repeat with `--apply`.
5. Run it again. It must find only the exceptions.
6. Open a few IDs as an admin. Then unset the variables, and delete the backup when it is no longer needed: it still holds the IDs.

For each row, the script uploads the file, reads it back, compares checksums, and only then saves the key and clears the column. It can be stopped and run again at any time. A failure or mismatch may leave a copy in the bucket, and the report names its key. Running again reuses that file. If the ID is replaced before then, delete the file by hand. Files over 5 MB are moved too.

Exceptions are left unchanged: text that is not base64, files that are not JPEG, PNG or PDF, and rows that already have a file in the bucket. What to do depends on the profile's status:

- `DRAFT` or `REJECTED`: the professional uploads a new ID, which also clears the old column.
- `PENDING`: it cannot be approved without an ID in the bucket. Reject it with a reason that asks for a new one.
- `APPROVED`: the professional cannot upload. Decide case by case, before phase 4 drops the column.
