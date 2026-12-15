# Team portal layout

[Open the offline preview](../../../previews/Team-portals.html) or [see the full directory](../../../previews/Portal-directory.png). The preview uses synthetic September records. Download the HTML and open it in a browser with JavaScript enabled. The preview runs locally and resets on reload.

## How to explore

1. Start with [Private equity](../../../previews/Portal-pe.png). Compare sponsor letters, open a holding and follow its Dataverse source. **Finance handoff** shows how the staged schedule compares to the controller's figures.
2. Open the **CFO book** and change **PE in review** to **PE approved**. Three holdings worth $28.8M join the opening six worth $37.0M. Select **PE returned** to see the alternative decision. The selector switches between sample outcomes. It cannot authorize a submission.
3. From [the CFO book](../../../previews/Portal-CFO.png), follow **Borrower leverage** to the loan, the amended ceiling and the certificate. A valuation can be approved while a risk finding remains open.
4. Open [Investment operations](../../../previews/Portal-operations.png). Select a trade break to compare both extracts. The review links back to the responsible team without creating a new position.

## Shared structure

Keep the company book and directory in the rail. In the full product, lead with the signed-in user's team, then show other permitted portals. Keep account permissions separate from the order of links. The offline preview exposes every example for design review.

Investment teams open on **Overview**, then **Positions**, a specialist tab, **Sources** and **Finance handoff**. The figures distinguish proposed team marks from the amount in Finance. Operating teams open on **Overview**, then a review queue, **Sources** and **Review route**. These teams pass along evidence, findings and decisions.

| Investment team | Specialist tab | Evidence |
| --- | --- | --- |
| Private equity | Sponsor updates | Quarterly letters and sample holding extract |
| Public credit | Issuer brief | Filing, release and maturity disclosure |
| Private credit | Covenants | Signed amendment and compliance certificate |
| Asset-based lending | Borrowing base | Receivables, exclusions and draw |
| CLOs | Pool tests | Trustee report, ratings and limits |
| Real estate debt | Rent rolls | Occupancy, rent changes and expirations |

| Operating team | Queue | Review destination |
| --- | --- | --- |
| Investment operations | Trade breaks | Reconciliation reviewer |
| Trading and risk | Risk exceptions | Risk reviewer and owning investment team |
| Fund reporting | Report checks | Reporting lead and Finance sponsor |
| Compliance and legal | Policy checks | Publication owner |
| Engineering and data | Feed checks | Data owner and source team |

## Hosted workflow

Open [the protected team directory](https://cameroncastle.com/secret#teams) to run the working handoffs. The hosted Lab tracks the most recent team schedule separately from the approved value in the CFO book. Follow a position to its valuation, vehicle and source. Review sponsor updates, issuer disclosures or trade breaks in the [review queue](https://cameroncastle.com/secret#findings). The [hosted guide](../../../hosting/README.md) explains how to use the five mock roles.

The six asset classes and five operating groups are illustrative. The hosted Lab uses one simulated Finance sponsor for evidence decisions. The table above shows potential specialist reviewers. Confirm the actual reporting hierarchy, record permissions and release responsibilities before connecting employer systems.

## Rebuild

From the repository root, run `python3 ChatGPT/lab/secret/export_portals.py`. Run `python3 ChatGPT/lab/secret/portals/check.py` with Python Playwright and Chromium installed to check the tabs, navigation, evidence links and approval scenarios and regenerate the screenshots. The layout reuses the Lab's theme, hosted styles, stamp, approval rules and synthetic fixtures. It does not modify the deployed Worker.
