# WELD

**W**eld **E**valuation, **L**ogging & **D**ocumentation

Private engineering register foundation. See [architecture and roadmap](PLAN.md). The application has no EIDA network client. Fonts, scripts, data and processing stay local at runtime.

## Start on Windows

Double-click **Start-WELD.cmd** and open [WELD](http://127.0.0.1:8080). Keep the window open. Stop it with Ctrl+C before restarting. Python 3.14 and Node.js 24+ with npm must be on PATH. The first installation downloads packages. The launcher builds the UI, runs Alembic and binds only to IPv4 loopback. If requirements change, reinstall them in .venv and run npm ci in frontend.

Create the first administrator locally with a password of 12 or more characters. No default credentials. On a shared computer, complete setup before leaving the server running. Select synthetic training data only for a training workspace. It adds a labelled synthetic project, 206 welds and 24 material records. Otherwise the two initial packages have no engineering schema or conditions.

By default the launcher uses backend/weldauto.db (SQLite). Set DATABASE_URL to a PostgreSQL SQLAlchemy URL before starting to use an existing server. Changing the database connection does not transfer records. Use a local disk, restrict filesystem access to trusted users and protect the database, backups and workbooks as confidential files. Do not run SQLite on a network share.

## Navigate the engineering workspace

Open **All applications** in the upper left for the labelled module list. The left rail opens each application in a work tab. Switch between tabs to return to your register filters, column arrangement and inspected record within the same project and package. Close a tab to clear its temporary view. The Explorer tree and the selectors above the work area share the same scope.

| Action | Control |
| --- | --- |
| Find a weld or material across accessible packages | Ctrl+K, then select a result |
| Expand or collapse Explorer | Ctrl+B |
| Filter the current register | Filter this view, column filters or status selector |
| Save the current search | Bookmark icon in the register toolbar |
| Inspect the record without leaving the table | Click a data cell or open Details |
| Pin the current record | Star in Details |
| Review workbook changes | Dashboard → Import reviews → workbook |
| Inspect changes and calculations | Details → History or Checks |
| Set theme, change density or sign out | Initials in the upper right |

Favorites, recent record IDs, saved searches and layouts use local browser storage. Only use a trusted browser profile. Saved search terms and filter values can include confidential information. Signing out does not erase those preferences. Tabs are temporary and do not save draft edits.

The work queue combines pending imports, revisions and blocking errors. Select a row to open its record or import. The comparison filter changes which rows you see. The final approval still acts on the whole batch and rejects every unselected row, including hidden ones.

## Walk through a weekly cycle

1. Choose a project and package. On package-specific screens the first available package is selected if you came from an all-package view. Check the name above the work area. Create more projects or duplicate a package in Projects & Packages.
2. Under Column Manager, define material and weld fields separately. Choose one or more key columns. Identity is the ordered tuple of exact key strings in a package and register. Use Text for identifiers, including heat numbers. Changing an existing key requires a planned migration. Hide fields that should leave the grid. Export flags and field order control the general workbook independently of EIDA.
3. In Mapping Manager, configure optional exact-match weld/material pairs. Every pair must be nonblank and equal. A unique candidate is linked automatically. Open a revision to resolve ambiguity or inspect issues. A still-valid manual selection is retained. The synthetic examples demonstrate mechanics only.
4. Weekly Imports accepts XLSX up to 20 MB, under 100 MB expanded. Use values-only sheets with unique nonempty headings, at most 500 columns and 100,000 worksheet rows. Stage one sheet per batch. Supply workbooks containing only data the package reviewers may access. The **whole original file**, including other worksheets, is retained. Use text cells for long codes. Simple all-zero number masks are preserved. Excel precision already lost cannot be recovered. Dates use ISO and numbers are limited to 15 significant digits for typed output.
5. Choose the sheet, header, operation and source mappings. Unmapped existing fields survive. Mapped blanks clear values when approved. For historical imports optionally map a status column using the exact names below. Stage and inspect each difference. New rows can be selected together. Duplicate identifiers, unchanged rows, invalid statuses and missing keys cannot be approved. Required-value errors can be imported for correction but block exports.
6. Approve selected rows and explicitly reject the remainder. The entire review commits together. A stale batch needs a fresh preview. Reject all to close an obsolete batch. Approving import changes and granting workflow approval are separate actions. A historical status that requires approval needs administrator review.
7. Search Overall Master with Ctrl+K. Open the revision link to inspect values, calculations, comments, previous values and export history. Double-click editable cells. Shift-click a second cell for rectangular copy. Paste tab-separated Excel cells from a selected starting cell. Use row checkboxes for bulk actions. For fill-down select rows first, then click the source cell. Edits stay in the browser until confirmed. Use one package per write or export. Save column layout to this browser. Activity & Audit History searches prior values in change events.
8. Resolve blocking issues. Select records and confirm status changes explicitly. Export Manager lists approved welds. Overall Master and Material Master provide independent selected-row reports. Master exports include workflow status and revision. The preview shows up to 30 rows. The historical download is the original output, even after revisions.

### Workflow and EIDA

Draft, Under review, Validated, Approved, Exported, Uploaded to EIDA, Accepted, Rejected and Requires revision are distinct values. Completion and matching are derived separately. Spreadsheet exports never confirm an upload or acceptance. Master reports preserve status. EIDA exports require Approved, no blocking errors and a configured 49-heading mapping. Successful generation creates an immutable workbook, records source IDs and revisions and changes the status to Exported. Confirm external outcomes manually. Changes to previously submitted data trigger revision review. Re-export of an amended EIDA record requires fresh approval. No automatic resubmission.

The official template has not been supplied. Mapping Manager accepts 49 unique destination heading and field pairs copied from two Excel columns. Field type controls the basic cell format. Qualify ordering, dates, formatting, blank fields and acceptance against the approved workbook before any real use.

### Rule editor

Use the visual comparison and group controls or enter restricted expressions. Example for a synthetic field `IF(BLANK(FIELD("Demo")), "Example", UPPER(FIELD("Demo")))`. Empty target means a validation test that must pass. Active rules run in dependency order with list order as a tie-breaker. Expressions cannot run Python code. The evaluator traverses a small allowlist of expression nodes. Test against a JSON object with text values. The sample test has no live material rows. Saving publishes enabled rules and retains disabled drafts. Restore a configuration through Projects & Packages. Audit revisions and snapshots remain intact.

### Permissions

Administrators manage settings, accounts and all operations. Operators stage imports and edit unprotected data. Reviewers decide staged changes. Approvers set statuses and export. Read-only accounts can view permitted records and history. Select packages during account creation to restrict access. Empty scope grants global access. Only administrators currently combine edit and review permission for direct changes to submitted records. Local Argon2 passwords and expiring eight-hour cookie sessions are intended for loopback. Use a dedicated database role, TLS, login throttling and a reviewed company identity integration before any network deployment.

## PostgreSQL with Docker Compose

Install Docker Desktop with Linux containers. Run from PowerShell in the repository root. An existing .env should contain a URL-safe POSTGRES_PASSWORD.

```powershell
if (-not (Test-Path .env)) {
  "POSTGRES_PASSWORD=$([guid]::NewGuid().ToString('N'))$([guid]::NewGuid().ToString('N'))" | Set-Content -Encoding ascii .env
}
docker compose up --build
```

Stop the laptop server first because both use port 8080. PostgreSQL has no published port. The named database volume persists across ordinary compose down. Keep .env out of Git. Never remove the volume to restart.

## Backup and restore

For SQLite, stop the app, copy backend/weldauto.db to a dated, access-controlled backup and check the copy with SQLite PRAGMA integrity_check. To recover, retain a separate copy of the current file, restore the verified copy to backend/weldauto.db while stopped and restart. For PostgreSQL, use a fresh filename for every backup. This example avoids PowerShell binary redirection and restores to a separate empty database.

```powershell
docker compose exec db pg_dump -U weld -Fc -f /tmp/weld.dump weld
docker compose cp db:/tmp/weld.dump ./weld-backup.dump
docker compose cp ./weld-backup.dump db:/tmp/restore.dump
docker compose exec db createdb -U weld weld_recovery
docker compose exec db pg_restore -U weld -d weld_recovery --exit-on-error /tmp/restore.dump
```

Verify record counts, audit events and historical downloads in the recovery database before switching the application connection. Revoke restored sessions by clearing only the recovery database's sessions table. Store copies off the workstation under approved access controls. No scheduled backup runs automatically.

## Development checks

```powershell
Set-Location backend
../.venv/Scripts/python -m pytest -q
../.venv/Scripts/python -m alembic check
Set-Location ../frontend
npm.cmd exec -- vitest run
npm.cmd run build
```

For frontend development run Vite with npm run dev and run uvicorn main:app on loopback port 8000 from backend after migrating. The API and UI can be developed separately.

## Scope of this foundation

The register virtualizes rendering but the API returns the accessible dataset and audit history together. Benchmark real volumes before use. Server-side paging, indexed material ranking, large asynchronous imports and shared materials across packages remain future work. Configuration is package-local. Rule inheritance, joint and branch applicability, named functions, rich formula autocomplete, reference lookups, configurable role policies, per-user field grants, approval transition policies and dedicated reporting are not complete. Material matching links IDs and does not yet populate engineering fields. No record deletion is exposed. Real schemas, field mappings, workflow rules, matching priorities and EIDA qualification are pending. Test with non-confidential copies first.

