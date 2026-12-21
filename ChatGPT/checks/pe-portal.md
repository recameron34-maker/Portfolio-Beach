# Private equity team book and Excel imports

[Login](https://cameroncastle.com/secret/team/portal) · [One-page team guide](../previews/PE-team-guide.pdf) · [Blank template](../previews/Portfolio-Beach-PE-template.xlsx) · [Worked example](../previews/Portfolio-Beach-PE-example.xlsx)

Choose **Login** on the homepage. Use a PE code and authenticator. The owner sets the private organization name during first setup and issues individual codes from **Manage access**. Editors and the owner can save and submit. Reviewers return or approve. PE readers see only the approved version. The public demo, the old trial book and other teams have no link to this book. See [access and recovery](../hosting/README.md#pe-storage-and-operations).

## First load

[First sign-in walkthrough](../previews/PE-portal-setup.png) · [Validation review](../previews/PE-portal-import.png) · [Save receipt](../previews/PE-portal-saved.png)

These screenshots use the isolated example book. Your first sign-in opens an empty portfolio.

1. Use the **blank template** with authorized PE records. Leave the worked example in local tests. Start with Holdings and independent Control totals by date and currency. The Input map and Field guide describe supporting registers.
2. Choose **Import Excel**, **Validate holdings**, **Save to portal**, then **Confirm save**. Wait for **Verified on server**. Compare the displayed totals with your independent source.
3. Open **Data** to review position issues and workbook coverage. For a register-only update, supply the full updated sheets and leave Holdings empty. Select **Validate supporting sheets**. A populated register replaces that entire register. Missing and empty registers are retained.
4. Use the team book to submit and review the version. Only a separate reviewer can release it to PE readers. Keep unencrypted exports inside approved storage.

## Map existing sources offline

[Download the source-review workbook](../previews/Portfolio-Beach-source-review.xlsx) in a separate copy. The Fields tab lists the input columns by worksheet. Record the source system, source field and owner role for each required mapping. The Review tab counts confirmations, gaps, external systems and remaining items by area. Additional needs holds requirements absent from the workbook. Keep completed mappings within the approved environment. Never import this review file into the portal or commit a filled copy.

Regenerate the empty checklist from the main checkout with `python3 <path-to-this-folder>/pe-source-review.py` and the openpyxl and XlsxWriter libraries. It reads the published blank template's Field guide.

## Locate an earlier import

- **Personal portfolio** stores the open book in the browser. Keep the original tab open and use **Save workbook**. If encrypted autosave was enabled, use **Open saved portfolio** in the same browser profile with the separate passphrase. An Excel download is a local copy.
- **Team book** stores confirmed shared saves on the server. Check **Working book** and **Activity**. Check the version and date before importing a replacement. If the page reports a conflict, download a backup of pending changes before refreshing.
- **Login** reads the same team book. A blank reader view is expected until the first approval. A personal workbook or Dataverse preview never silently populates the shared book.

## Rehearse the handoff in a local test environment

1. In an isolated local test, sign in as owner or editor. Open **Import Excel**, select the worked example and **Validate holdings**. Expect six dated positions, four currency and date control totals, 32 supporting sheets and 62 supporting records. Review any exclusions and proposed replacements. The template has 89 tabs including the Input map, Field guide, Instructions, Control totals and Holdings.
2. Choose **Save to portal** and **Confirm save**. Look for [the server receipt](../previews/PE-portal-saved.png). Choose **Open PE portal**, sign out and sign in again. The stored version should be unchanged.
3. For September 30, 2026, check [two USD positions](../previews/PE-portal-positions.png) totaling 7,700,000.12. Open [Trial Cedar](../previews/PE-portal-history.png) and compare June and September marks. Switch to EUR for one position worth 1,600,000.00. Review [Sponsors](../previews/PE-portal-sponsors.png). The registers cover all dates and currencies.
4. Open **Team book**, choose **Submit for review** and have a separate reviewer approve it. Verify the approval in a PE reader session. A new draft should leave PE readers on the last approval.
5. For a second import, use the same investment IDs. Each incoming date replaces all holdings for that date. Each supplied, populated supporting sheet replaces the entire register. Omitted and blank supporting sheets leave previous data in place. A repeated import needs confirmation before replacement.

## Coverage and limits

Open **Input map** for a list of applicable sheets by module. Review **Position input checks** on the validation screen or in **Data**. This example has no issues under those specific checks. [Trial Rowan](../previews/PE-portal-fund.png) has two approved cash flows linked through Commitments. Its September gross IRR should read 7.0%. Older trial exports can omit the status and will need the correct status from their source before the flows are used in IRR.

Read the [scope and exclusions](../hosting/portal/COVERAGE.md) before planning an integration. The workbook supports collection for planned features in addition to the active portal. Some fields remain reference-only.

The 14 Holdings fields feed schedule values and history. The 996 supporting columns cover 84 registers for portfolio detail, pipeline, sponsors, documents, valuations, capital activity, reporting, analytics and data quality. The field guide gives required columns, types and links. The supporting registers are read-only. Spreadsheet rows cannot provide a document body, grant access, execute trades, authorize payments or substitute for the review workflow. Company use requires the approved hosting and identity controls in [decision 0034](https://github.com/recameron34-maker/Portfolio-Beach/blob/main/docs/decisions/0034-real-data-paths.md).

The shared save limit is 8 MB of JSON, 10,000 dated holdings and 20,000 supporting rows. The workbook reader accepts up to 24 MB and 96 worksheets. Downloaded backups are unencrypted.

## Local verification

Run the [offline browser check](pe-portal.mjs) from the mounted main checkout with dependencies installed and a Wrangler dry-run directory. Use `node <path-to-this-folder>/pe-portal.mjs <dry-run-directory>`. It uses an isolated SQLite object and generated credentials. It compares the example with the downloaded backup, closes the browser profile and restarts the local server with the same SQLite files. A separate editor signs in from a new browser profile. The test verifies the version and restored records, checks both reporting dates, visits every supporting worksheet and checks the replacement warning. The companion [team check](../hosting/team-check.mjs) covers role separation, approval, stale saves, revocation and reset.

The [all-sheets check](pe-all-sheets.mjs) fills the downloadable template in memory using synthetic test cells, including mutually exclusive terms on separate rows. It verifies 1,015 input columns, recalculates the controls, reads every supporting register through the XLSX reader and checks the server's save validation. These are transport tests. The worked example illustrates one handoff. Run `node <path-to-this-folder>/pe-all-sheets.mjs` from the main checkout after building the XLSX package.
