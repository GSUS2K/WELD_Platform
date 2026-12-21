# WELD

**W**eld **E**valuation, **L**ogging & **D**ocumentation

Private engineering register foundation. See [architecture and roadmap](PLAN.md). The application has no EIDA network client. Fonts, scripts, data and processing stay local at runtime.

## Standalone Windows executable

[Download WELD.exe from GitHub Releases](https://github.com/GSUS2K/WELD_Platform/releases). Choose the Windows executable under Assets. Preview builds require local package configuration and verification against approved output before production use.

Double-click WELD.exe and keep its small launcher open. The interface opens in your default browser on 127.0.0.1 port 8080. Select **Open WELD** to reopen it or **Stop and exit** to shut down. No separate Python, Node.js or Docker installation is needed to run the executable. It extracts its runtime into a temporary directory on startup.

The executable uses SQLite in %LOCALAPPDATA%/WELD by default. It respects WELD_DATA_DIR and ignores DATABASE_URL. Replacing the executable leaves the database in place. Moving only the executable to another Windows account or computer starts a separate workspace. Back up the database before moving or updating. The launcher takes a backup before upgrading an existing versioned database.

### Build from source

On Windows, run `powershell.exe -NoProfile -File .\Build-WELD.ps1` from the repository root with the development prerequisites below. This creates `release/WELD.exe` and runs an isolated self-test. To repeat the check, start the executable with the `--check` argument and verify exit code 0. Failures are logged to %TEMP%/WELD-check-error.log.

The public build contains no private issuer or report prefix configuration. Set issuer priorities, location restrictions and report conversions in Mapping Manager before processing. The optional build parameter `-PackageDefaults` accepts a private weld-package-defaults.json keyed by package name with priorities, restrictions, requireLocation and reports. An executable built with site defaults contains those settings. Keep it private. Never include credentials, database files or workbook records in the settings.

## Start from source on Windows

Double-click **Start-WELD.cmd** and open [WELD](http://127.0.0.1:8080). Keep the window open. Stop it with Ctrl+C before restarting. Python 3.14 and Node.js 24+ with npm must be on PATH. The first installation downloads packages. The launcher builds the UI, runs Alembic and binds only to IPv4 loopback. If requirements change, reinstall them in .venv and run npm ci in frontend.

Create the first administrator locally with a password of 12 or more characters. No default credentials. On a shared computer, complete setup before leaving the server running. Select synthetic training data only for a training workspace. It adds a labelled synthetic project, 206 welds and 24 material records. Otherwise the two initial packages start empty with the [confirmed configuration](CONDITIONS.md). New blank packages have no assumed conditions. Duplicate a configured package to reuse its settings.

By default the launcher uses %LOCALAPPDATA%/WELD/weld.db (SQLite). Set WELD_DATA_DIR to choose another private folder. On first use of the default location only, WELD copies a legacy backend/weldauto.db after verification. The legacy file is retained for recovery. Set DATABASE_URL to a PostgreSQL SQLAlchemy URL before starting to use an existing server. Changing the database connection does not transfer records. Use a local disk, restrict filesystem access to trusted users and protect the database, backups and workbooks as confidential files. Do not run SQLite on a network share.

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
2. In Column Manager, use stable IDs and editable display names. Keep heat numbers and identifiers as text. In Mapping Manager, review the provisional comparison fields, welding conditions and EIDA output. Preview, test and publish approved changes. Legacy packages use explicit key fields.
3. Use Material Master for shared records and ISO Master for drawing references. Use the reference register designer to create additional masters. Select independent From, To and ISO references in a weld's details. Review the selected revisions. These manual links do not imply technical eligibility.
4. Weekly Imports accepts XLSX and XLSM up to 20 MB, under 100 MB expanded. Use at most 500 columns and 100,000 worksheet rows. The reader uses stored formula results without executing Excel or macros. Refresh calculations and save before import. Missing caches and cell errors block mapped rows. Unmap unused inputs. Duplicate and empty headings carry their Excel column letter. Stage one sheet per batch. Supply workbooks containing only data the package reviewers may access. The **whole original file**, including other worksheets, is retained. Use text cells for long codes. Simple all-zero number masks are preserved. Excel precision already lost cannot be recovered. Dates use ISO and numbers are limited to 15 significant digits for typed output.
5. Choose the sheet, header, operation and source mappings. Unmapped existing fields survive. Mapped blanks clear values when approved. For historical records choose Overall Master historical import in Weekly Imports, give a source reference and choose a default state or map a separate workflow column using the exact names below. Historical staging is add-only and skips active calculations. The original batch and audit snapshot remain available when a reviewer starts a working revision through Reprocess. Stage and inspect each difference. New rows can be selected together. Resolve provisional conflicts before approval. Use a separate verified workflow field for historical statuses. Never map the output Status default to workflow. Unchanged rows and invalid statuses are blocked. Required-value errors can be imported for correction but block exports.
6. Approve selected rows and explicitly reject the remainder. The entire review commits together. A stale batch needs a fresh preview. Reject all to close an obsolete batch. Approving import changes and granting workflow approval are separate actions. A historical status that requires approval needs administrator review.
7. Search Overall Master with Ctrl+K. Open the revision link to inspect values, calculations, comments, previous values and export history. Double-click editable cells. Shift-click a second cell for rectangular copy. Paste tab-separated Excel cells from a selected starting cell. Use row checkboxes for bulk actions. For fill-down select rows first, then click the source cell. Edits stay in the browser until confirmed. Use one package per edit. Export Manager can combine packages within a project. Save column layout to this browser. Activity & Audit History searches prior values in change events.
8. Resolve blocking issues. Select records and confirm status changes explicitly. Export Manager lists approved welds. Overall Master and Material Master provide independent selected-row reports. Master exports include workflow status and revision. The preview shows up to 30 rows. The historical download is the original output, even after revisions.

### Workflow and EIDA

Draft, Under review, Validated, Approved, Exported, Uploaded to EIDA, Accepted, Rejected and Requires revision are distinct values. Completion and matching are derived separately. Spreadsheet exports never confirm an upload or acceptance. Master reports preserve status. EIDA exports require Approved, no blocking errors and a configured 49-heading mapping. Successful generation creates an immutable workbook, records source IDs and revisions and changes the status to Exported. Confirm external outcomes manually. Changes to previously submitted data trigger revision review. Re-export of an amended EIDA record requires fresh approval. No automatic resubmission.

Configured packages preserve the 49 headings and order. Review the applicable fields, separate output defaults and all date and number formatting before operational use. Sample records support previews only for EIDA. Use the stored output file for historical evidence.

### Rule editor

Use the visual comparison and group controls or enter restricted expressions. Example for a synthetic field `IF(BLANK(FIELD("Demo")), "Example", UPPER(FIELD("Demo")))`. Empty target means a validation test that must pass. Active rules run in dependency order with list order as a tie-breaker. Expressions cannot run Python code. The evaluator traverses a small allowlist of expression nodes. Test against a JSON object with text values. Configured processing previews use the package master data. Legacy previews use no material rows. Saving publishes enabled rules and retains disabled drafts. Restore a configuration through Projects & Packages. Audit revisions and snapshots remain intact.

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

For SQLite, use Settings → Back up SQLite database or run `.venv/Scripts/python backend/storage.py` from the repository root. Stop WELD for recovery and run `.venv/Scripts/python backend/storage.py restore "path-to-backup.db"`. Confirm RESTORE only after checking the selected file. The command backs up the current database, verifies the replacement and clears restored sessions. For PostgreSQL, use a fresh filename for every backup. This example avoids PowerShell binary redirection and restores to a separate empty database.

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

## Reporting and configuration

Register definitions use permanent field IDs and separate display labels. Use Reports to select stored data, filter, sort, group, pivot, count, sum or average, then save or export the result. Count uses one current record ID per row. Distinct excludes empty values. Numeric aggregates omit blanks. A weld report reads stored fields before processing. Its current scope comes from the active project and package. Shared registers are global. Summary drill-down retains exact filters. Configure dashboard widgets from saved reports. Reconciliation compares selected sources in one direction. Swap sources to check missing records in the other direction. Only the first six candidates per comparison are shown.

## Weekly processing and submission

1. Use Reference registers to maintain Specification, WPS, Welder and NDT masters. Enter canonical values and separate confirmed aliases with a vertical bar. Configure working fields, drawing snapshot, ISO mapping, severity, formats, issuer preferences and size rules under Settings → Mapping Manager. Older installations can load the confirmed package defaults into a draft before publishing. A new blank installation still needs approved master entries and a drawing report.
2. In Material Master choose Overall or the package register to edit that source independently. The linked structures share field definitions. Select the primary source separately in Mapping Manager. Optional fallback runs only after an empty eligible search. In master imports, load Excel, UTF-8 CSV or pasted tab-separated rows with headers. For updates, select stable match fields and preview mapped differences. Conflicts block the operation. Existing record IDs can be used as links in configured text fields.
3. Weekly Imports accepts a different layout each week. Select source headings for Pipe specification, WPS, Incoming joint, fittings and Source ISO. Inspect the detailed mappings before staging. For repair reports, map extra fields in the NDT settings. Separate multiple references with commas, semicolons, vertical bars or line breaks. Preserve slashes within report numbers.
4. In Weld Workspace choose a weld and open Links. Review the issuer, material register and selected revision. Confirm the From choice before selecting a dependent To entry. The displayed maximum is a candidate only. Add a verified entry directly from Links when necessary. Record physical references separately from EIDA representations. Maintain the external EIDA entry manually.
5. Resolve blocking checks. NDT suggestions cannot enter output without confirmation. The master can store approved exceptions for reuse. Configured inspection fields do not prove that inspection took place.
6. In Export Manager choose a batch, search results or checked rows. Enable Combine packages only for a combined file. Review exclusions and warnings. Explicit re-export includes eligible previously exported or submitted records and preserves their status. After an external upload, confirm selected unchanged exported rows with the submission date and supporting reference. Report confirmation checks unique ISO, sheet and weld identifiers and optionally revision. It also compares exact, applicable EIDA headings present in the report with the export snapshot, including blank differences. Differences block confirmation. A report with only mapped keys provides identity evidence only. Keep the original workbook for evidence. No EIDA network submission occurs.

## Scope of this foundation

Registers and reports use paged queries. The legacy weld workspace still retrieves accessible welds and audit history together. Large weekly reviews need further scaling. Role and package checks are available. Field-level permission grants, named functions, richer formula editing, advanced workflow transitions, full configuration lifecycle coverage, additional view types and production EIDA qualification remain open. No external AI or automatic submission is connected.


### Weekly review shortcuts

A populated Master backup worksheet is suggested automatically. A single saved mapping with the same sheet name, header row and ordered headings is suggested for review. Check specification, location and any changed sources before staging. Use separate profiles for different layouts. The full preparation workbook is unnecessary once the confirmed reference registers and mappings are available locally.

Use the issue filter in Weld Workspace to review ISO resolution, material sides and header-size entries. Open the material dropdown in a description column to confirm a candidate. The Links panel provides source and revision details. Save pending edits before selecting materials. A changed branched From choice clears the dependent To choice. Reprocess accepts a focused row or a same-package selection and requires a reason. Use the record history to inspect source and submission evidence.

Projects and Packages supports configuration JSON download, validation and review before publishing, duplication, and restoration as a new version. A copied package needs its own drawing and ISO reference selections. Keep configuration files, local executables containing site defaults, and engineering evidence private.
