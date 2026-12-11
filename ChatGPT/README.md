# Portfolio Beach Lab

The Lab models a company-wide portal in which investment teams own their workspaces and contribute approved positions to one CFO book. Team names, reporting classes and September 2026 balances are illustrative. Its invitation-only routes start at `/secret`. The repository branch contains the prototype and three walkthroughs you can open directly in a browser.

| Open | What you can do |
| --- | --- |
| [Onboarding walkthrough](previews/Onboarding.html) | Follow the credit and operations teams from scope definition through sponsor review and sign-off. |
| [Team portals, CFO positions and released report](previews/Finance.html) | Open a team, follow its approved contribution into the CFO book, inspect a holding and download the released synthetic positions. |
| [Microsoft setup after approval](previews/Microsoft-setup.html) | Find the environment settings, client connection, first Dataverse read and optional Power Apps handoff. |
| [Run the Lab](lab/secret/README.md) | Issue invitations, rehearse the two local MCP servers, stage the PE batch and approve it as a separate sponsor. |
| [Local coding agent for Mac](local-ai/README.md) | Install Ollama and Aider, make a disposable offline test edit, then open a coding session. |
| [Cloud setup](cloud/START.md) | Install dependencies with [the setup script](cloud/install.sh) and run the main project's synthetic development environment. |

![The six team portals and their contributions to the CFO book](previews/Company-portals.png)

The six reporting classes are a proposed hierarchy for the Lab. The September 2026 example grows from six holdings worth $37.0 million to nine worth $65.8 million when the sponsor approves three PE holdings. A production rollout needs the approved reporting hierarchy, data sources and access controls.

On GitHub, download the HTML walkthrough you want and open the file locally. The walkthroughs include their own assets. To change data and work through the review steps yourself, run the Lab from your clone. This command creates a disposable database, starts the local server and prints single-use invitations for each role.

```sh
python3 ChatGPT/lab/secret/lab.py demo
```

Use the public credit research invitation to stage a bond feed, the sponsor invitation to approve it, and the CFO invitation to see the result. Separate browser profiles can keep each seat signed in. The [Lab guide](lab/secret/README.md) covers all six team workspaces and the reporting workflow.
