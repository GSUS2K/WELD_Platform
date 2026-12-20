# WELD implementation plan

Weld Evaluation, Logging & Documentation
1. Establish a private modular monolith. frontend/src contains independent React views, an API client and shared controls. Vite proxies /api in development. backend contains FastAPI routes, SQLAlchemy persistence, workbook processing, rules and tests. Docker Compose runs PostgreSQL and the API with a built SPA. A local SQLite fallback supports laptop evaluation.
2. Deliver the vertical workflow first. Configure package fields and identity, stage historical or weekly workbooks, compare against current rows, review exceptions, commit selected changes atomically and export selected snapshots. Overall Master is the permanent register. Weld Records is a scoped view of that register.
3. Extend processing after receiving engineering definitions. Confirm identifier normalization, completion evidence, material relationships, shared rules and exact EIDA schema with representative workbooks. Then qualify with larger files, concurrency, backup recovery and company identity.

## Relational schema
Users 1:N expiring sessions. Projects 1:N packages with versioned JSON configuration. Packages 1:N records unique on package, kind and composite identity. Each record has current data, workflow status, revision and submission history flag. Batches store original workbook bytes, mapping, configuration version and staged changes with base revisions. Append-only events retain before and after images for every mutation. Exports retain frozen schema, record IDs, revision values and output bytes. No automatic external submission. Separate material and weld namespaces. Enforce permissions at API boundaries and use optimistic version checks on writes.

