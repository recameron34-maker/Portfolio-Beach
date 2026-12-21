# Portfolio Beach Lab

The Lab models a company-wide portal in which investment teams own their workspaces and contribute approved positions to one CFO book. Team names, reporting classes and September 2026 balances are illustrative. Open the [hosted Lab](https://cameroncastle.com/secret) with your owner code. You can switch between Team analyst, Operations analyst, Finance sponsor, Reporting and CFO in a single tab. For a shared PE schedule, use the hosted team book below.

**[Login to the saved PE portfolio](https://cameroncastle.com/secret/team/portal)** · [Full Excel template](previews/Portfolio-Beach-PE-template.xlsx) · [Worked example](previews/Portfolio-Beach-PE-example.xlsx) · [Trial guide](checks/pe-portal.md) · [Workbook coverage](hosting/portal/COVERAGE.md) · [Source review](previews/Portfolio-Beach-source-review.xlsx) · [Positions](previews/PE-portal-positions.png) · [Phone](previews/PE-portal-mobile.png)

Choose **Import Excel**, load the synthetic example, choose **Validate holdings**, then **Save to portal** and **Confirm save**. Wait for **Verified on server**. **Open PE portal** displays the saved team book in the Portfolio Beach positions grid. Only the approved copy reaches Finance. The public demo, personal browser portfolio and CFO rehearsal each have separate data.

**[PE team trial](https://cameroncastle.com/secret/team)** · [Owner sign-in](https://cameroncastle.com/secret/team/owner) · [Team instructions](hosting/README.md#start-a-pe-team-trial) · [Trial workbook](previews/Portfolio-Beach-team-trial.xlsx) · [Checks and rollout](checks/2026-12-21.md)

Open **Manage access** as owner. Give each editor, reviewer and Finance reader a separate seven-day team code. Sessions last up to eight hours. Earlier workbook passes do not grant access. Import the synthetic two-quarter workbook once and use **Save draft** to share it. After **Submit for review**, a reviewer can return the schedule or approve it for Finance. Only the approved version is visible to Finance.

**[Personal PE portfolio](https://cameroncastle.com/secret/pe-portal/portfolio)** · [Excel template](previews/Portfolio-Beach-holdings.xlsx) · [Add an investment](previews/PE-entry.png) · [Import](previews/PE-import.png) · [Desktop](previews/PE-portfolio.png) · [Phone](previews/PE-portfolio-phone.png)

Enter a synthetic investment directly or load Excel or CSV positions. Check totals by currency and date, correct a position, review changes before replacing a period and undo the latest change. Save an Excel backup or opt into encrypted autosave in one browser profile. To resume, use **Open saved portfolio** and your separate passphrase. The Dataverse trial opens a read-only view of a successful sandbox read. The public demo and the CFO rehearsal remain separate. [Workflow and limits](hosting/README.md#open-a-private-pe-portfolio) · [Trial checks](checks/2026-12-20.md)

**CFO workspace** · [Firm AUM](https://cameroncastle.com/secret#aum) · [Edit assumptions](https://cameroncastle.com/secret#assumptions) · [Scenarios](https://cameroncastle.com/secret#scenarios) · [Close status](https://cameroncastle.com/secret#close)

Explore a $101.8B illustrative planning mix across six asset classes. The model uses rounded public chart estimates and an assumed $1B asset-based lending allocation within private and structured credit. Submit an estimate from [Public credit](https://cameroncastle.com/secret#team-bonds/outlook), switch to CFO and review the effect on the firm total. Scenario changes and planning approvals stay separate from the quarter-end book.

[Desktop](previews/CFO-AUM.png) · [Phone](previews/CFO-AUM-phone.png) · [Allocation method](previews/CFO-assumptions.png) · [CFO review](previews/CFO-decision.png) · [Scenario example](previews/CFO-scenarios.png) · [Close status](previews/CFO-close.png)

**Hosted team portals** · [All teams](https://cameroncastle.com/secret#teams) · [Private equity](https://cameroncastle.com/secret#team-pe) · [Investment operations](https://cameroncastle.com/secret#team-operations) · [Review queue](https://cameroncastle.com/secret#findings)

The six investment portals share a handoff to Finance. Each approved schedule replaces that team’s previous contribution. Five operating portals track evidence and exceptions. Compare a custody file with the trade book, submit a finding and switch to Finance sponsor to review it. These decisions leave the position totals unchanged.

[Private equity](previews/Team-PE.png) · [Private equity on mobile](previews/Team-PE-phone.png) · [Private credit](previews/Team-credit.png) · [Investment operations](previews/Team-operations.png) · [Sponsor queue](previews/Team-queue.png)

**Offline design preview** · [Interactive layout](previews/Team-portals.html) · [Portal directory](previews/Portal-directory.png) · [Design notes](lab/secret/portals/README.md)

Download the interactive layout and open it in a browser to explore six investment teams, five operating teams and their shared CFO book. The layout is an offline proposal. Use the PE scenario selector to see how a sponsor decision affects the book.

**PE trial** · [Connection setup](https://cameroncastle.com/secret/pe-portal#setup) · [Setup preview](previews/PE-setup.png) · [Reconciliation preview](previews/PE-trial.png) · [December 17 checks](checks/2026-12-17.md)

Choose **Test sample connection** to verify tool discovery without requesting rows. Run the September sample to compare the three holdings, $26M cost and $28.8M fair value with the source. The trial screenshot uses simulated Microsoft responses. The separate Team holdings page has its own access and deployment requirements.

Start in [PE data connection](https://cameroncastle.com/secret/pe-portal). Run a sample read, stage the three holdings, then switch to Finance sponsor to see the impact on the CFO totals before approving. The [hosted guide](hosting/README.md) covers the full quarter end and the prerequisites for read-only access to Dataverse.

![Interactive CFO book after the PE schedule is approved](previews/CFO-book.png)

[Sign in](previews/Sign-in.png) · [Opening book](previews/Team-index.png) · [Mobile view](previews/Team-mobile.png) · [PE connection](previews/PE-data.png) · [Sponsor review](previews/Sponsor-review.png) · [Released report](previews/Quarter-end.png)

| Open | What you can do |
| --- | --- |
| [Onboarding walkthrough](previews/Onboarding.html) | Follow the credit and operations teams from scope definition through sponsor review and sign-off. |
| [Team portals, CFO positions and released report](previews/Finance.html) | Open a team, follow its approved contribution into the CFO book, inspect a holding and download the released synthetic positions. |
| [Microsoft setup after approval](previews/Microsoft-setup.html) | Find the environment settings, client connection, first Dataverse read and optional Power Apps handoff. |
| [Run the Lab](lab/secret/README.md) | Issue invitations, rehearse the two local MCP servers, stage the PE batch and approve it as a separate sponsor. |
| [Local coding agent for Mac](local-ai/README.md) | Install Ollama and Aider, make a disposable offline test edit, then open a coding session. |
| [Cloud setup](cloud/START.md) | Install dependencies with [the setup script](cloud/install.sh) and run the main project's synthetic development environment. |

The six reporting classes are a proposed hierarchy for the Lab. The September 2026 example grows from six holdings worth $37.0 million to nine worth $65.8 million when the sponsor approves three PE holdings. A production rollout needs the approved reporting hierarchy, data sources and access controls.

On GitHub, download the HTML walkthrough you want and open the file locally. The walkthroughs include their own assets. To change data and work through the review steps yourself, run the Lab from your clone. This command creates a disposable database, starts the local server and prints single-use invitations for each role.

```sh
python3 ChatGPT/lab/secret/lab.py demo
```

Use the public credit research invitation to stage a bond feed, the sponsor invitation to approve it, and the CFO invitation to see the result. Separate browser profiles can keep each seat signed in. The [Lab guide](lab/secret/README.md) covers all six team workspaces and the reporting workflow.
