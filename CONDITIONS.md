# WELD condition register

This register documents the package defaults. The active configuration and its revision are stored in the local database. Retain earlier revisions and exported files. Check the package version before applying any change.

| Decision | State | Behaviour |
| --- | --- | --- |
| Weld ID | Confirmed | Persistent database ID independent of drawing fields and optional external ID |
| Import matching | Provisional | Compare project, corrected ISO, sheet and weld number exactly across accessible packages. Preserve original ISO separately. Review collisions and missing keys. No automatic merge. |
| Revision and package scope | Awaiting clarification | Drawing revision is a separate field. Only a reviewer can select an existing target in the active package. |
| Numeric sheet references | Confirmed | For enabled profiles, compare and export numeric sheet numbers written as 1 of 3 or 1 OF 3 as 1/3. Retain original source text and leading zeros. Other references are unchanged. |
| Welder mapping | Confirmed | Default Root to first and Cap to second. Preserve both when supplied. Copy the sole value in either direction in processing. Preserve the incoming cells in the original batch. |
| Welding date | Confirmed | A recorded date counts as welded. Missing IDs require correction. No date and no IDs means unwelded. IDs without a date require correction and remain unresolved. Never synthesize dates. |
| Visual | Confirmed | Output Y for welded and blank otherwise. Removing the date clears calculated Visual. |
| EIDA layout | Confirmed | Retain 49 ordered headings, 35 applicable by default. The remaining 14 output cells stay blank. Applicability does not imply required. |
| EIDA Status | Confirmed | Output Accepted independently of workflow, welding and external submission. File generation only marks Exported. |
| Comments | Confirmed | Output F02B03 for F02B03 and blank for F02B04. Internal messages stay separate. |
| Issuers | Site configuration | Apply location eligibility before issuer priority. Review missing locations where configured. Priority sorts eligible results. Every multiple match requires explicit confirmation, including across issuers. |
| Material sources | Confirmed | Overall or package register. Overall fallback is off by default and uses identical eligibility criteria. |
| Classification | Confirmed | BRANCH is branched. FILLET PIPE to PIPE and PIPE to OLET are branched. Reverse OLET to PIPE is unbranched. The configurable OLET family includes SOCKOLET and WELDOLET for classification. Unlisted directional combinations require review. BUTT, SW and SOCKET are unbranched. Unknown or insufficient inputs need review. BUTT outputs BW, the other confirmed types output FW. |
| Matching | Confirmed | Match heat, spec, fitting and numeric nominal size independently. Branched From searches sizes first. Confirm ambiguous header sizes, then use the selected size for To and EIDA. Never create inferred material rows. |
| Validation | Confirmed | Material issues block welded joints by default. Unwelded material gaps are informational. An administrator can document an exception without changing the material outcome. |
| Field defaults | Confirmed | Print Y, Validated N, Discipline Piping, Weld Type Schedule. Letters then digits means normal. One additional trailing letter means additional. Review other formats. |
| Inspection output | Confirmed | Welded records receive Y, A and the welding date for both QCR and QAR groups. Otherwise leave blank. These are output defaults only. |
| NDT | Confirmed | Use confirmed mappings first. Only configure source patterns after confirmation. Review transformations and every multi-report choice before export. The report year is editable. MT, PT and PAUT input patterns await confirmation. |
| Master validation | Confirmed | Map specification and WPS per workbook. Require exact master values or confirmed aliases. Check both processed welder IDs. Never infer missing identifiers. |
| Drawing resolution | Confirmed | Match original ISO against selected EIDA reference first. Use ISO Master on absence only. Any conflicting result needs review. |
| Formatting | Confirmed | Numeric revisions lose leading zeros. Normalize Shop and Field. Keep weld identifiers and suffixes intact. Other formatting requires configuration. |
| EIDA processing | Confirmed | Default to a single package. Combine eligible records on request. Never infer acceptance. Manual or unique report-backed confirmation requires user action, date and a reference. |
| Qualification and inspection criteria | Awaiting clarification | No additional welder qualification, inspection acceptance or WPS compatibility rules. |
| Progress | Awaiting clarification | Count records and observed states. No assumed targets, denominators or acceptance rates. |

## Review procedure

1. Record the source worksheet, cell, observed behaviour and proposed change in the private assessment. Keep confidential values outside source control.
2. Save a package draft. Check its field references, dependency order, before and after values and missing-value cases. The test uses the supplied sample and no live material candidates.
3. Publish explicitly after review. Use Projects and Packages to restore a prior compatible configuration. Changed calculations can require renewed review. Export snapshots stay unchanged.
4. A future language assistant may propose structured drafts through the same validation boundary. It must never receive production write access or execute commands. An authorised reviewer must inspect, test and approve a proposal before activation.
