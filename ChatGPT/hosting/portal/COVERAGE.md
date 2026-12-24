# What the PE workbook collects

Use the [shared PE portal](https://cameroncastle.com/secret/team/portal) and choose **Import Excel**. The standalone personal portfolio and Microsoft sandbox use smaller layouts. Use the full workbook for records authorized for PE team storage. Keep the personal and Microsoft sandboxes on example records. The public repository does not contain a firm-approved field inventory or an authorized source export for this comparison.

## Prepare the PE workbook

The 89 tabs consist of Holdings, Control totals, 84 optional supporting registers, Instructions, Input map and Field guide. The 1,015 guide entries cover 14 holdings fields, 5 reconciliation fields and 996 supporting fields. Each entry describes a column on a particular sheet. Some keys appear on multiple sheets.

1. Start with the full position schedule. Supply ID, name, vehicle, cost, fair value, currency and reporting date. Supply paid in, distributions and unfunded even when the amount is zero. Leave unknown inputs blank. Include an independent count, cost and fair value for every date and currency on Control totals when available.
2. Use **Input map** to select the applicable sheets. Start with Investment details, Companies, Vehicles, Sponsors, Valuations and Cash flows. Link each investment number to the same Holdings ID across dates. For a fund, link the commitment's Position ID to Holdings, then the cash flow's Commitment ID to Commitments. Provide dated contributions as negatives and receipts as positives. The PE portal uses flows with status `record_status.approved` or `approved`. Missing and other statuses are excluded from IRR. Importing an approval label does not approve the shared book.
3. Supply quarter-end financials for direct equity, credit performance for loans and fund reports for funds. Include prior periods and entry records for comparisons. Class terms, share balances, ownership changes and fund breakdowns are available to collect as reference data.
4. Choose **Validate holdings**. Expand **Position input checks** before saving or in **Data** after saving. Check missing amounts, investment details, period-specific monitoring rows, same-date Locked values, excluded cash flows and differences from Holdings. Cross-position and currency errors on linked cash flows stop import. A valid partial book can still be saved.
5. Review date and sheet replacements, choose **Save to portal**, then **Confirm save**. Wait for **Verified on server**. A backup includes all populated registers. A populated register replaces that entire sheet, while blank or missing registers retain prior records. After the first save, you can leave Holdings empty and choose **Validate supporting sheets** to check register updates against the working book.

The checks use the combined schedule and full input precision. A matching mark check compares a supplied Locked valuation to Holdings for the same period. The PE portal displays Holdings as provided. A missing same-date mark is a prompt to investigate even when the main application could carry an earlier locked mark forward. A zero issue count covers only the position checks described above. It does not certify a complete ledger, legal terms, loan accruals, every workflow, or every field a firm may require.

## What the comparison establishes

| Reference | Workbook coverage | Remaining responsibility |
| --- | --- | --- |
| 23 modules in `docs/04_MODULES.md` | The Input map lists the applicable sheets and collection boundaries for every module. | API, warehouse, report delivery, assistants and background-check services run outside the workbook. |
| 53 of the 67 tables the database had when this workbook was made | 601 business columns map directly. The check looks each one up in the compiled schema. Tables and columns that came since belong to the full portal. | System IDs, revisions, audit metadata, restricted payloads and technical fields are excluded where appropriate. The PE portal uses stable text IDs. |
| Three additional database tables | Delivery history, import sources and import lineage use aliases or source references. | Actual recipient identities, staged payloads, diffs and review actions stay in controlled systems. |
| Eleven remaining tables | Intentionally excluded. | Identity, consent, access policies, audit events, feature settings, request tracking, jobs, outgoing events and migrations belong to the application. |
| Planned features in `docs/03_DATA_MODEL.md` and calculations in `docs/08_CALCULATIONS_SPEC.md` | Extra fields include credit fund reports, fund terms, GP coverage, client consents, capital structures, subscription lines, benchmarks and liquidity assumptions. | These are read-only register inputs. Spreadsheet support alone does not implement the planned calculations, approvals, forecasting, extraction or report generation. |

The workbook cannot establish employee identity or information barriers, collect bank instructions, transport source files, provide an approval audit trail, execute payments or replace credentials and service configuration. Keep consent records, personal contact data, actual background-check findings, signed evidence and payment data in their authorized systems. Confirm coverage against the approved PE data dictionary, source layouts and owners. Reconcile the first production load to source totals inside the approved environment.

The limit is 96 tabs, 24 MB for both the uploaded workbook and its expanded parts, 160,000 cells on a sheet, 240,000 cells total, 10,000 dated positions, 20,000 supporting records and 8 MB for the shared JSON request. Whichever limit is reached first applies.

## Recheck after changes

With the packages built (`pnpm typecheck`), run `pnpm check:area` from the main checkout. The schema check names the tables, columns and modules the application gained, which the full portal takes, and fails only when a table or a column that a register was made from is gone. The browser check and worked workbook are versioned under `ChatGPT/checks` and `ChatGPT/previews` on the local-ai-development branch.
