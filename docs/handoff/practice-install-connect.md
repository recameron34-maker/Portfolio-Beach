# Outside practice and current documentation: easy to install, easy to connect

Written 2026-11-25. Public sources only. No name, figure or phrase from the repository was sent in any search or fetch.

## How to read this file

**How each source was read.** Three of the hosts that matter most (learn.microsoft.com, developer.mozilla.org, developer.hashicorp.com) and web.dev are outside this session's allowed network, so a direct fetch failed. The same pages are published from public documentation repositories, and those were reachable, so most pages below were read as the publisher's own source text, which carries the page date. Each source is marked:

- **[full]**: the publisher's source text of the page was read, in full or in the sections that bear on the point. The date is the one the page carries (`ms.date` for Microsoft pages).
- **[summary]**: only a search engine's summary of the page was read. Treat every statement resting on a [summary] source as needing a full read before anything is built on it.
- **[observed]**: something seen directly from this session today (a file that exists, a host that answered). It is an observation, not documentation.

**Unconfirmed** in the text means no source read today supports the statement. Nothing below is filled in from memory.

**Addresses.** Microsoft Learn addresses are given as the page's public address. The text was read from the matching file in MicrosoftDocs/entra-docs, MicrosoftDocs/azure-docs, MicrosoftDocs/azure-dev-docs, MicrosoftDocs/msteams-docs, MicrosoftDocs/fabric-docs, MicrosoftDocs/power-platform, MicrosoftDocs/edge-developer or microsoftgraph/microsoft-graph-docs-contrib. MDN pages were read from mdn/content, Terraform pages from hashicorp/web-unified-docs, OWASP pages from OWASP/CheatSheetSeries.

---

## 1. Microsoft identity platform: a single-page app and its API in one tenant

### What the documentation says

**Two registrations, one tenant.** Microsoft recommends the single-tenant account type for most applications, and notes an application object cannot be moved between tenants once made (S1). The web app is registered with redirect addresses under the "Single-page application" platform. That platform type is what turns on the authorization code flow with PKCE and cross-origin token redemption; PKCE is required for single-page apps, and client credentials are refused on any request that carries a browser origin (S8, S9). Redirect addresses must be https (localhost excepted), are case-sensitive, should be few, and must never be wildcards (S9, S12).

**The API exposes one delegated scope.** Under "Expose an API" the API gets an application ID address (default `api://<client id>`) and a named scope. Each scope has a "who can consent" setting (admins only, or admins and users), an enabled state, and separate wording for the admin and the user consent screens. A trusted client can be listed as a pre-authorized client application so its users are never shown a consent prompt for that scope; the page says to pre-authorize only clients you trust (S2).

**App roles carry the product's roles.** Roles are declared on the API's registration with a display name, a value (the string that arrives in the token's `roles` claim), a description, and allowed member types (users and groups, applications, or both). Roles are assigned to users and groups under Enterprise applications. When a signed-in user calls the API, the roles arrive in the access token. Microsoft's design advice is to use roles for stable categories (reader, writer, administrator) and keep finer-grained permissions in the application's own data. Roles and exposed scopes share a limit of 700 definitions per application (S3).

**Group assignment has a licence condition.** Assigning a group to an application (and so to a role) requires Microsoft Entra ID P1 or P2, and nested group membership is not followed (S4). Setting "Assignment required" to yes restricts sign-in to assigned users and groups; it can be set in the portal or with one PowerShell line (S5). Tenant-wide admin consent on its own lets every user in the tenant use the application unless assignment is required (S6).

**Consent.** By default a user can consent to delegated permissions that do not require admin consent, but a tenant can restrict that. Microsoft recommends allowing user consent only for apps from verified publishers; its built-in limited policy also admits apps registered in the tenant, and only for permissions the tenant has classed as low impact (S7). Tenant-wide admin consent can be granted by a Cloud Application Administrator or Application Administrator for any permission except Microsoft Graph application permissions; those need a Privileged Role Administrator. It can be granted from the Enterprise applications pane, from the registration's API permissions pane, or by opening an admin consent address of the form `https://login.microsoftonline.com/{organization}/adminconsent?client_id={client-id}` (S6). Grants can also be written through Microsoft Graph, which skips the interactive screen; the page warns that grants made that way take effect at once with no review (S13).

**What the API must check on every request.** Audience (for version 2.0 tokens the audience is the API's client id), tenant id, the subject, and the calling client. Authorization must never rest on email, preferred username or UPN; the stable key is tenant id plus object id. Checking only the tenant and the presence of an object id would also admit every service principal in the tenant, so check a role or group as well (S11). Only the API validates the access token: signature and issuer against the tenant's OpenID metadata document. The client treats the token as opaque (S10). An API with a custom identifier address should be set to version 2.0 access tokens and then accept only its own client id as audience (S12).

**Credentials.** Microsoft's order of preference for an application credential: a managed identity, then another platform's federated identity, then a certificate. Its wording on client secrets is not to use them. Applications should also set the app instance property lock (S12). A registration can trust a user-assigned managed identity as a federated identity credential, so a service running in Azure can act as that application with no secret or certificate; the page gives the exact issuer, subject and audience values, a Bicep example and a Node.js example using the Azure Identity library (S15).

**Calling Microsoft Graph for the signed-in user from the server.** The on-behalf-of flow exchanges the token the API received for a token to a downstream API. A single-page app cannot do this itself; it passes its token to a confidential middle tier, which authenticates with a secret or a certificate assertion (S14). The managed identity trust above is the route to that assertion with nothing stored (S15). Unconfirmed: that the MSAL library for Node accepts the managed identity assertion directly in an on-behalf-of call; the page shows the Azure Identity route, not MSAL Node.

**Tokens in the browser.** MSAL for the browser keeps its cache in session storage by default (cleared when the tab closes); local storage and memory-only are the alternatives. From version 4, local storage entries are encrypted with a key held in a session cookie (unless the user chose to stay signed in), which Microsoft describes as reducing how long artefacts persist, not as added security. Memory storage is the most secure and loses sign-in state on refresh (S16). Refresh tokens issued to a single-page app redirect expire after 24 hours, so a silent or interactive sign-in recurs at least daily (S8).

**What a template can do.** Microsoft Graph Bicep lets app registrations, service principals, federated identity credentials and groups be declared in Bicep beside Azure resources. It is reported generally available since July 2025 with a minimum Bicep version of 0.36.1 (S17, summary). It does not support what-if or deployment stacks (S18, summary; the stacks limit is confirmed in full by S38). The extension is imported by reference, for example `extension 'br:mcr.microsoft.com/bicep/extensions/microsoftgraph/v1.0:1.0.0'` (S15, S19). Unconfirmed: the current extension version tag, and whether delegated permission grants and app role assignments can be declared in it.

### Who must do what

| Step | A script or template can do it | A person must do it |
|---|---|---|
| Create the two registrations, single-page redirect addresses, the exposed scope, app roles, the pre-authorized client, version 2.0 tokens, the instance lock | Yes: Microsoft Graph Bicep, the Graph API or the Azure CLI, run by someone holding Application Developer or Cloud Application Administrator (S1, S2, S3, S15) | Someone with that role must run it; it is not an Azure subscription permission |
| Trust a managed identity as the API's credential | Yes (S15) | Run by an application administrator or the registration's owner |
| Tenant-wide admin consent for the delegated permissions | Possible through Graph (S13), but unreviewed | Recommended as a deliberate act by a Cloud Application Administrator, using the consent pane or the admin consent address (S6) |
| "Assignment required", and groups assigned to roles | Yes (S5) | The groups and their membership are the firm's; needs Entra ID P1 or P2 for groups (S4) |
| Conditional Access, sign-in frequency, device rules | Not read today | Tenant policy, owned by IT |

### What it means for a design

- The design needs **no client secret anywhere**. The web app is a public client, the API only validates tokens, and where the API must call Graph for the user it uses a managed identity as its credential.
- The install has **two phases run by different people**: Azure resources (a subscription role) and Entra objects (a directory role). Keep them as separate templates and separate steps. This is forced anyway, because the Entra part cannot sit in a deployment stack or a what-if.
- "Connect Microsoft sign-in" in a Connections page is a **guided hand-off, not a form**: show the exact permissions and why each is needed, then give the administrator the consent address to open. No field for a secret is needed.
- Pre-authorize the web app for the API's scope so no person on the team ever sees a consent prompt for the product's own API.
- Map product roles to app roles assigned to groups, set assignment required, and treat **Entra ID P1 or P2 as a precondition the firm must confirm** (it is a licence, so it goes to the owner and IT, not to the build).
- The preflight should check the things that fail silently: redirect address type is single-page, token version is 2.0, assignment is required, the consent has been granted, and the managed identity trust matches (S15 notes a wrong issuer, subject or audience is accepted without error and only fails at token exchange).

### Sources

- S1. "Register an application in Microsoft Entra ID", Microsoft Learn, learn.microsoft.com/entra/identity-platform/quickstart-register-app, page date 2026-05-14 [full]
- S2. "Configure an application to expose a web API", Microsoft Learn, learn.microsoft.com/entra/identity-platform/quickstart-configure-app-expose-web-apis, 2025-05-14 [full]
- S3. "Add app roles to your application and receive them in the token", Microsoft Learn, learn.microsoft.com/entra/identity-platform/howto-add-app-roles-in-apps, 2026-09-25 [full]
- S4. "Manage users and groups assignment to an application", Microsoft Learn, learn.microsoft.com/entra/identity/enterprise-apps/assign-user-or-group-access-portal, 2026-04-01 [full, licensing sections]
- S5. "Restrict a Microsoft Entra app to a set of users", Microsoft Learn, learn.microsoft.com/entra/identity-platform/howto-restrict-your-app-to-a-set-of-users, 2024-07-19 [full, relevant sections]
- S6. "Grant tenant-wide admin consent to an application", Microsoft Learn, learn.microsoft.com/entra/identity/enterprise-apps/grant-admin-consent, 2025-03-25 [full]
- S7. "Configure how users consent to applications", Microsoft Learn, learn.microsoft.com/entra/identity/enterprise-apps/configure-user-consent, 2025-06-15 [full, relevant sections]
- S8. "Microsoft identity platform and OAuth 2.0 authorization code flow", Microsoft Learn, learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow, 2026-01-09 [full, single-page app sections]
- S9. "Redirect URI (reply URL) best practices and limitations", Microsoft Learn, learn.microsoft.com/entra/identity-platform/reply-url, 2025-05-14 [full, relevant sections]
- S10. "Access tokens in the Microsoft identity platform", Microsoft Learn, learn.microsoft.com/entra/identity-platform/access-tokens, 2025-05-14 [full, validation sections]
- S11. "Secure applications and APIs by validating claims", Microsoft Learn, learn.microsoft.com/entra/identity-platform/claims-validation, 2025-03-21 [full]
- S12. "Security best practices for application properties in Microsoft Entra ID", Microsoft Learn, learn.microsoft.com/entra/identity-platform/security-best-practices-for-app-registration, 2026-10-01 [full, relevant sections]
- S13. "Grant or revoke API permissions programmatically", Microsoft Learn, learn.microsoft.com/graph/permissions-grant-via-msgraph, 2025-04-25 [full, prerequisites and cautions]
- S14. "Microsoft identity platform and OAuth 2.0 On-Behalf-Of flow", Microsoft Learn, learn.microsoft.com/entra/identity-platform/v2-oauth2-on-behalf-of-flow, 2025-01-04 [full, relevant sections]
- S15. "Configure an application to trust a managed identity", Microsoft Learn, learn.microsoft.com/entra/workload-id/workload-identity-federation-config-app-trust-managed-identity, 2025-06-06 [full]
- S16. "Caching in MSAL" (MSAL.js for the browser), Microsoft, github.com/AzureAD/microsoft-authentication-library-for-js (lib/msal-browser/docs/caching.md), dev branch as of 2026-11-25; the public npm registry lists @azure/msal-browser 5.30.0 as latest [full]
- S17. "What's new: Microsoft Graph Bicep", Microsoft Learn, learn.microsoft.com/graph/templates/bicep/whats-new [summary]
- S18. "Microsoft Graph Bicep feature limitations and restrictions", Microsoft Learn, learn.microsoft.com/graph/templates/bicep/limitations [summary]
- S19. "Use Bicep extensions", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/bicep-extension, 2026-06-01 [full]

---

## 2. Microsoft Graph delegated permissions: mail, calendar, files and sites

### What the documentation says

**Delegated is the least-privilege default.** With a delegated permission the app can never reach more than the signed-in user can; effective access is the overlap of what the app was granted and what the user holds. Microsoft's own wording is that delegated is the recommended approach whenever it meets the need, and application permissions are highly privileged (S21, S12). Even where a delegated permission does not require admin consent by default, a tenant's consent policy can still stop users consenting (S21).

**Consent needed, by permission** (delegated column of the reference, S20):

| Need | Least-privileged delegated permission | Admin consent required by default |
|---|---|---|
| Sign-in and own profile | `User.Read` | No |
| Mail metadata, no body, no preview, no attachments | `Mail.ReadBasic` | No |
| Mail including bodies | `Mail.Read` | No |
| Calendar events without body or attachments | `Calendars.ReadBasic` | No |
| Calendar events in full | `Calendars.Read` | No |
| The user's own files | `Files.Read` | No |
| Every file the user can reach, anywhere | `Files.Read.All` | No |
| Items in every site the user can reach | `Sites.Read.All` | No |
| Only sites the firm has named for the app | `Sites.Selected` | No (delegated); Yes (application) |
| Only named lists, items or files | `Lists.SelectedOperations.Selected`, `ListItems.SelectedOperations.Selected`, `Files.SelectedOperations.Selected` | Yes |
| Keep access when the user is away | `offline_access` | No |
| Send a notification into a user's Teams activity feed | `TeamsActivity.Send` | No |
| The user's task lists | `Tasks.Read` | No |

**Selected permissions for SharePoint.** All the Selected scopes now work in delegated as well as application mode. Consent alone gives no access: a second, explicit step grants the app a role (read, write, owner, full control) on a named site, list, item or file, and the token must carry the scope. Miss any of the three and there is no access. Either control point revokes it: remove the site grant, or revoke the consent. Granting at site level does not break permission inheritance; granting on lists, items or files does. Granting a site-level role needs `Sites.FullControl.All`, a high bar by design (S22).

**Change notifications.** A subscription to mail works with delegated `Mail.ReadBasic` or `Mail.Read`; to events with delegated `Calendars.Read`; to a OneDrive for Business drive with `Files.Read.All`; to a SharePoint list with `Sites.Read.All` (S24). Subscriptions expire: Outlook mail, events and contacts in under seven days (under one day if the notification carries the item's data), drive items and SharePoint lists in under 30 days (S25). The receiving address must be a publicly reachable https endpoint; it must answer within three seconds, and the advice is to queue the notification and reply 202. Delivery can instead go to Azure Event Hubs or Event Grid (S25, S26). Lifecycle notifications tell the app when a subscription needs reauthorizing, was removed, or missed changes; the subscription's life and the access token's life are separate (S27).

**If application permissions were ever used for mail.** Exchange's role-based access control for applications is the current way to scope an application to named mailboxes, and Microsoft describes application access policies as legacy. Any unscoped tenant-wide grant in Entra must be removed, or the scoping has no effect (S28, summary).

**Telling the firm what is asked for.** Microsoft's guidance for app builders: request the fewest and least-privileged permissions; document each permission in plain language with the use it serves and what stops working if it is not granted; group permission changes into one release and announce them ahead; keep the app useful when a permission is refused by switching off only the feature that needs it (S23).

### What it means for a design

- **Metadata-only capture needs no mail body at all.** `Mail.ReadBasic` and `Calendars.ReadBasic` return no body and no attachment, which fits a rule that raw bodies are never stored. Reading a body to summarise it needs `Mail.Read`; that can be a separate, later consent (incremental consent), shown as its own line in the Connections page with its own switch.
- **Documents: prefer delegated `Sites.Selected` with the firm naming the sites.** It is narrower than `Files.Read.All` or `Sites.Read.All`, needs no admin consent by default in delegated mode, and gives IT two independent off switches. The site grant itself is done once by IT with a high-privilege account outside the product; the product never holds that privilege.
- **Background capture under delegated permissions has a cost the design must state.** Working while the user is away needs `offline_access` and a refresh token kept on the server for each person who opts in. That token is a credential. Options, in order of least stored material: capture only during a signed-in session or through an Outlook add-in action; keep per-user tokens encrypted under a vault key with the managed identity as the only reader; or an application permission scoped to named mailboxes, which under the project's rules needs its own decision record first.
- **Subscriptions are a repeatable operation.** Renewal before expiry, reaction to the three lifecycle events, and a catch-up read after a missed-changes event are exactly the kind of named, tested runbook the project already calls for. The Integration Health probe should report days to expiry per subscription.
- **A public webhook conflicts with private networking.** Either route it through the front door with a narrow path and validation, or take delivery through Event Hubs or Event Grid so nothing new is exposed. The receiver must queue and reply at once.
- **The registry entry for each Microsoft connection should carry the permission list verbatim**, with for each: delegated or application, whether admin consent is required, why it is needed, and what stops if refused. That is Microsoft's own advice (S23) and it is what an IT reviewer asks first.

### Sources

- S20. "Microsoft Graph permissions reference", Microsoft Learn, learn.microsoft.com/graph/permissions-reference, 2026-09-14 (regenerated weekly) [full, the entries named above]
- S21. "Overview of Microsoft Graph permissions", Microsoft Learn, learn.microsoft.com/graph/permissions-overview, 2025-12-26 [full, relevant sections]
- S22. "Overview of Selected permissions in OneDrive and SharePoint", Microsoft Learn, learn.microsoft.com/graph/permissions-selected-overview, 2024-11-07 [full]
- S23. "Best practices for using Microsoft Graph permissions", Microsoft Learn, learn.microsoft.com/graph/best-practices-graph-permission, 2024-11-07 [full]
- S24. "Create subscription" (Graph v1.0 reference), Microsoft Learn, learn.microsoft.com/graph/api/subscription-post-subscriptions, 2024-10-28 [full, permissions table]
- S25. "Set up notifications for changes in resource data", with its subscription lifetime table, Microsoft Learn, learn.microsoft.com/graph/change-notifications-overview, 2024-12-27 (table 2024-11-07) [full]
- S26. "Receive change notifications through webhooks", Microsoft Learn, learn.microsoft.com/graph/change-notifications-delivery-webhooks, 2025-01-15 [full, relevant sections]
- S27. "Reduce missing change notifications and removed subscriptions", Microsoft Learn, learn.microsoft.com/graph/change-notifications-lifecycle-events, 2024-12-20 [full, relevant sections]
- S28. "Role Based Access Control for Applications in Exchange Online" and "Application Access Policies (legacy)", Microsoft Learn, learn.microsoft.com/exchange/permissions-exo/application-rbac [summary]

---

## 3. A one-command, repeatable install from infrastructure as code

### What the documentation says

**Bicep, checked locally.** The Bicep command line builds a file to a template (`build`), builds a `.bicepparam` file to parameters (`build-params`), formats, and lints. Lint returns errors and rule violations and takes a configuration file from version 0.49. If a file references a module in an external registry, build and lint restore it over the network unless `--no-restore` is given, in which case an uncached module is an error (S29). The command line is a single self-contained binary that can be installed by hand without the Azure CLI, and Microsoft documents copying it onto a machine with no internet access (S34). The default lint rules include several on secrets: secure parameters must not have defaults, outputs must not contain secrets, parameter files must not hold secure values (S31).

**Snapshots: a local, offline test of infrastructure.** `bicep snapshot` (generally available from Bicep 0.41.2, no experimental flag) evaluates a `.bicepparam` file into a normalized list of predicted resources and writes it to a file; in validate mode it compares the code against the saved file and prints a difference. It runs locally, does not query Azure, and needs no sign-in; subscription id, resource group, location and tenant id are supplied as arguments. Microsoft presents it for refactoring, review, CI, and explicitly as a guardrail when an AI agent changes Bicep. Its stated limits: no live resource data, partial evaluation of runtime expressions, coverage only of the parameter files supplied, and no check of permissions, quotas or name availability (S29, S30).

**One parameters file.** A `.bicepparam` file is linked to its template with `using`, can inherit from a base file with `extends`, and can read environment variables. Microsoft says a parameters file is plain text and must not hold sensitive values; a secret is passed by reference to a vault with `getSecret`, so only the vault's id appears (S32, S33).

**Preflight and what-if need an account.** Server-side validation has two parts: static validation, and preflight in which Azure asks each resource provider whether the deployment is feasible. Preflight catches name conflicts, wrong scope, missing permissions, unregistered providers and invalid versions, and stops the deployment before it starts. It is best effort and does not catch runtime failures (S36). What-if predicts changes against live resources; from Azure CLI 2.76 a validation level can be chosen (full, full without the write-permission check, or template only). It expands at most 500 nested templates and cannot resolve some references (S35).

**Deployment stacks.** A stack manages a set of resources as one unit: resources dropped from the template are detached or deleted as chosen, and deny settings block changes made outside the stack. Two built-in roles exist. Known issues that shape a design: a stack at resource group scope does not protect its own resource group, so the guidance is to deploy at subscription scope and declare the group in the file; a stack cannot delete Key Vault secrets; deny settings do not reach child resources unless asked; and the Microsoft Graph provider is not supported in stacks (S37, S38).

**The Azure Developer CLI.** `azd` wraps provisioning and deployment behind a few commands driven by `azure.yaml`. It supports Bicep (default) and Terraform. Hooks run scripts before and after commands (`preprovision`, `postprovision`, `predeploy`, `postdeploy`, `preup`, `postup` and others), can be made cross-platform, and fail the command unless told to continue. Infrastructure can be split into layers with declared dependencies and their own hooks. `requiredVersions` pins the tool version. `azd provision --preview` shows changes without making them, and `--no-prompt` fails instead of asking when a value is missing (S39, S40, S41). `azd pipeline config` sets up federated sign-in from GitHub Actions by default, with no stored client secret (S42, S43). Its environment values are kept in `.azure/<name>/.env` files and are updated with template outputs (S45). Terraform support in `azd` is still beta, federated pipeline credentials are not supported for Terraform, and Terraform needs its own Azure CLI sign-in (S43, S44).

**Terraform, for comparison.** `terraform validate` checks syntax and internal consistency without touching remote state or provider interfaces, but needs an initialized directory with provider plugins installed; `terraform init -backend=false` does that without a backend (S46). From version 1.7, `terraform test` can mock providers so tests run without credentials or infrastructure (S47).

### Which can be validated with no account

| Check | Needs an Azure account | Needs network | Note |
|---|---|---|---|
| `bicep build`, `bicep lint`, `bicep build-params`, `bicep format` | No | Only to restore registry modules or extensions | With local modules only, fully offline (S29) |
| `bicep snapshot` (create and validate) | No | Same condition | Golden-file test of predicted resources (S30) |
| Preflight (`az deployment ... validate`) | Yes | Yes | The firm's IT runs it (S36) |
| What-if, stack what-if | Yes | Yes | Before every real deployment (S35) |
| `azd provision --preview` | Yes | Yes | (S41) |
| `terraform validate` | No | Yes, to fetch providers at `init` | (S46) |
| `terraform test` with mocked providers | No | Yes, to fetch providers at `init` | (S47) |

**Observed from this session today** (S48): the Bicep release download answered (through its redirect), as did `mcr.microsoft.com` (where Bicep's public modules and the Graph extension are published) and `releases.hashicorp.com`. `registry.terraform.io` did not answer, so a Terraform `init` that fetches providers would not work here as things stand. No Bicep, Terraform, Azure CLI or `azd` binary is installed in the sandbox. Nothing was downloaded or run.

### What it means for a design

- **Bicep fits this build better than Terraform**, on the evidence: its checks run with only one binary and no account, snapshots give a deterministic test that can sit beside the other gates, and it is the default for `azd`. Keep modules local to the repository so lint, build and snapshot never need the network.
- **One parameters file per environment that inherits from a base file**, holding no secret. Secrets are vault references. The lint rules that catch secrets in parameters and outputs should be raised from warning to error in the lint configuration.
- **Preflight in three layers.** In the repository: lint, build and snapshot (no account). In a preflight script the installer runs before anything is created: tool versions, signed-in account, required roles, registered providers, name availability, then Azure's own validation and what-if. After: health endpoints and the canary. `azd` hooks are the documented place for the first and last of these.
- **Use a deployment stack at subscription scope with the resource group declared in the file**, so removal is clean and outside changes are blocked. Keep the Entra objects out of it (separate template, separate step, separate role).
- **The pipeline signs in by federation**, never a stored secret. `azd pipeline config` produces that for GitHub Actions with Bicep.
- **`.azure/` must be ignored by source control** and must never hold a secret; `azd` writes template outputs there.
- The repository cannot prove the install works. What it can prove is: the templates compile, the lint is clean, the predicted resources match an approved snapshot, the parameters file holds no secret, and the scripts' logic passes tests against recorded responses. Say exactly that in the install guide.

### Sources

- S29. "Bicep CLI commands", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/bicep-cli, 2026-10-30 [full, build, lint and snapshot sections]
- S30. "Test Bicep changes with snapshots", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/snapshots, 2026-11-06 [full, relevant sections]
- S31. "Use Bicep linter", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/linter, 2026-10-29 [full, default rules]
- S32. "Create a parameters file for Bicep deployment", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/parameter-files, 2026-06-17 [full, relevant sections]
- S33. "Use Azure Key Vault to pass a secret as a parameter during Bicep deployment", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/key-vault-parameter, 2026-06-26 [full, opening sections]
- S34. "Install Bicep tools", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/install, 2026-07-23 [full, manual and air-gapped install]
- S35. "Bicep what-if: preview changes before deployment", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/deploy-what-if, 2026-03-03 [full, relevant sections]
- S36. "Preflight: server-side validation before deployment", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/deploy-preflight, 2026-05-14 [full]
- S37. "Create and deploy Azure deployment stacks in Bicep", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/deployment-stacks, 2026-11-09 [full, relevant sections]
- S38. "Known issues for deployment stacks", Microsoft Learn, learn.microsoft.com/azure/azure-resource-manager/bicep/deployment-stacks-known-issues, 2026-11-09 [full]
- S39. "Customize your Azure Developer CLI workflows using command and event hooks", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/azd-extensibility, 2026-06-11 [full, relevant sections]
- S40. "Azure Developer CLI's azure.yaml schema", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/azd-schema, 2026-11-19 [full, infra, hooks, requiredVersions, workflows]
- S41. "Azure Developer CLI reference", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/reference, 2026-11-18 [full, provision and deploy]
- S42. "Explore Azure Developer CLI support for CI/CD pipelines", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/configure-devops-pipeline, 2026-06-12 [full]
- S43. "Configure a pipeline using GitHub Actions", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/pipeline-github-actions, 2026-07-20 [full, authentication notes]
- S44. "Use Terraform as an infrastructure as code tool for Azure Developer CLI", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/use-terraform-for-azd, 2026-06-11 [full, opening sections]
- S45. "Work with Azure Developer CLI environment variables", Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/manage-environment-variables, 2025-08-06 [full, relevant sections]
- S46. "terraform validate command reference", HashiCorp, developer.hashicorp.com/terraform/cli/commands/validate, Terraform 1.14 documentation, last modified 2025-11-19 [full]
- S47. "Tests: provider mocking", HashiCorp, developer.hashicorp.com/terraform/language/tests/mocking, Terraform 1.14 documentation, last modified 2025-11-19 [full, opening sections]
- S48. Reachability of tool download hosts from this session, 2026-11-25 [observed]

---

## 4. Hosting a web app, an API, workers and PostgreSQL with managed identities

### What the documentation says

**Passwordless is the stated direction.** Microsoft's recommended way for an app to reach Azure services is a managed identity plus role-based access, so there is no password to store or rotate. It notes that moving a password into an environment variable only moves the risk (S55).

**Container Apps identities.** An app can have one system-assigned identity (lives and dies with the app) and several user-assigned identities (standalone, reusable, survive the app). Init containers cannot use managed identities in some environment types (S49).

**Secrets by reference.** A Container Apps secret is either a literal value or a reference to a Key Vault secret fetched with a named identity. Microsoft says not to put values directly in a production environment and to use the reference. The identity needs the Key Vault Secrets User role. Changing or removing a secret does not touch running revisions; a new revision or a restart picks it up. The operation that lists secrets returns plain text, so the right to call it must be tightly held; for jobs, the right to start a job is also enough to read its secrets (S50). App Service has the same reference mechanism for app settings, with a user-assigned identity for the case where the reference is needed at creation time (S54).

**Health probes.** Container Apps supports startup, liveness and readiness probes over HTTP or TCP. An HTTP status from 200 to 399 is success. HTTP probes are the place to check dependencies before reporting ready (S51).

**Jobs.** A job runs to completion and stops. It can be started manually, on a schedule (a cron expression), or by an event such as a queue message. Microsoft's own example for a schedule job is a nightly financial report (S52).

**Networking.** An environment can be internal (no public endpoint) with private endpoints, and Azure Front Door can reach a container app over a private link (S53).

**PostgreSQL without a password** (S56, summary only). The flexible server accepts a Microsoft Entra access token in place of a password; a managed identity requests the token for the database scope; the Entra administrator of the server creates a database role mapped to the identity with a helper function; tokens are short-lived and the application must refresh them; the server can be set to Entra authentication only. Community answers disagree on details for user-assigned identities. Read the three pages in full before the database module is written.

**The pipeline's identity.** GitHub Actions signs in to Azure by OpenID Connect against a federated credential on an application or a user-assigned managed identity. Only identifiers (client, tenant, subscription) are stored in GitHub, no secret (S57, S58).

**Deploying with `azd`.** `azd` deploys container apps and container app jobs, with an image-based or a revision-based strategy (S59).

### What it means for a design

- **Container Apps is a sound default for all four runtime pieces**: web and API as apps, long-running workers as apps, batch work as schedule or event jobs. It gives probes, revisions, managed identities and vault references without a cluster to run.
- **One user-assigned identity per service, least privilege each.** User-assigned is the type the Entra trust in topic 1 requires, and it exists before the app does, which avoids ordering problems on first install.
- **The health endpoints the project already defines map directly onto the probes**: liveness shallow, readiness on the database and critical adapters only. A deep check on an optional connection must not make a replica unready (see topic 8).
- **A kill switch must not depend on a secret refresh.** Because a changed secret is only seen after a new revision or restart, switches should be read from the database or a configuration service on every call, as the project's standards already say.
- **"Connected" in the Connections page can be derived, not stored**: the connection is by managed identity or by vault reference, and the page shows the reference's name and the identity's name, never a value. Nobody in the product can list secrets.
- **Database access by token changes the connection code**: a token provider with refresh, in place of a password in a connection string. The local in-process database in the build sandbox keeps a mock credential, which the production guard must already refuse.
- **Private networking is compatible with the rest**, at the cost of the webhook question raised in topic 2 and the gateway question in topic 7.

### Sources

- S49. "Managed identities in Azure Container Apps", Microsoft Learn, learn.microsoft.com/azure/container-apps/managed-identity, 2025-06-03 [full, relevant sections]
- S50. "Manage secrets in Azure Container Apps", Microsoft Learn, learn.microsoft.com/azure/container-apps/manage-secrets, 2026-09-04 [full, relevant sections]
- S51. "Health probes in Azure Container Apps", Microsoft Learn, learn.microsoft.com/azure/container-apps/health-probes, 2025-11-06 [full]
- S52. "Jobs in Azure Container Apps", Microsoft Learn, learn.microsoft.com/azure/container-apps/jobs, 2026-09-16 [full, opening sections]
- S53. "Networking in an Azure Container Apps environment", Microsoft Learn, learn.microsoft.com/azure/container-apps/networking, 2025-06-25 [full, relevant sections]
- S54. "Use Key Vault references as app settings" (App Service), Microsoft Learn, learn.microsoft.com/azure/app-service/app-service-key-vault-references, 2026-04-09 [full, relevant sections]
- S55. "Passwordless connections for Azure services", Microsoft Learn, learn.microsoft.com/azure/developer/intro/passwordless-overview, 2026-06-24 [full]
- S56. "Connect with managed identity in Azure Database for PostgreSQL flexible server", "Use Microsoft Entra ID authentication" and "Manage Microsoft Entra roles", Microsoft Learn, learn.microsoft.com/azure/postgresql/security/security-connect-with-managed-identity (and security-entra-configure, security-manage-entra-users) [summary]
- S57. "Authenticate to Azure from GitHub Actions by OpenID Connect", Microsoft Learn, learn.microsoft.com/azure/developer/github/connect-from-azure-openid-connect, 2024-07-01 [full, relevant sections]
- S58. "Workload identity federation", Microsoft Learn, learn.microsoft.com/entra/workload-id/workload-identity-federation, 2025-04-09 [full, relevant sections]
- S59. "Deploying to Azure Container Apps and Container App Jobs" (Azure Developer CLI), Microsoft Learn, learn.microsoft.com/azure/developer/azure-developer-cli/container-apps-workflows, 2026-09-30 [full, opening sections]

---

## 5. What makes a web app installable, and what a service worker must not cache

### What the documentation says

**The requirements are small.** For Chromium browsers (Chrome, Edge, Samsung Internet) to offer installation, the page must link a web app manifest with: a name or short name; icons including a 192 pixel and a 512 pixel image; a start address; a display mode; and no "prefer related applications" flag. It must be served over https (localhost excepted). Every page must link the manifest (S60).

**A service worker is not required to be installable.** MDN states this directly (S60). Chrome's own account is that it dropped the requirement for a service worker with a fetch handler from version 108 on mobile and 112 on desktop, because sites were adding empty handlers only to pass the check (S68, summary; the posts date from 2021 to 2023).

**Support differs by browser** (S60, S61):

| Platform | What works |
|---|---|
| Chrome and Edge on Windows, macOS, Linux | Install from the address bar when a manifest is present; they can also install any site as an app without one |
| Safari on macOS 14 and later | "Add to Dock", with or without a manifest |
| Firefox on desktop | Does not install from a manifest |
| Android | Chrome (on devices with Google services) and Samsung Internet install a real app entry; other browsers add a shortcut |
| iPhone and iPad, 16.4 and later | Install from the Share menu in Safari, Chrome, Edge and Firefox |

On iOS and iPadOS 26, every site added to the Home Screen is reported to open as a web app by default, with or without a manifest (S69, S70, summary).

**What the person sees.** When Edge finds an installable app it shows an "App available" icon in the address bar; one click installs it and it then runs in its own window like any other program (S72).

**An administrator can push it.** Edge has a policy that silently installs a list of web apps for users on Windows and macOS, set through Group Policy or Intune; users cannot remove them. Community threads report some rough edges with icons and shortcuts (S71, summary).

**What a service worker must not do with confidential figures.** The browser's Cache interface is storage the script fully controls: entries are not updated unless the script asks and never expire unless the script deletes them, and the interface does not honour HTTP caching headers (S62). So a `no-store` header on an API response does nothing to stop a service worker copying that response into the cache. OWASP's guidance for offline applications is specific: do not put responses containing sensitive data into the Cache interface; the worker's code must exclude them explicitly and delete any already stored; keep sending `no-store` for the ordinary HTTP caches; serve the worker script only over https; restrict its scope; and keep a documented recovery process that updates or unregisters a bad worker and clears its caches (S66). `no-store` tells every HTTP cache not to keep the response, and is different from `no-cache` (S64).

**Sign-out.** OWASP recommends returning a `Clear-Site-Data` header at sign-out or session end so stored material is removed (S67). The header's `"cache"` directive clears the HTTP cache for the origin; `"storage"` clears local storage, session storage, IndexedDB and also unregisters service workers; `"cookies"` clears cookies for the whole registered domain including subdomains (S63).

**Browser storage is not a safe.** OWASP: anything in local storage or IndexedDB can be read by someone with access to the machine's browser profile and by any script injection; do not keep session identifiers, tokens or sensitive data there (S66). MDN's caching guide describes precaching as right for resources the app is certain to need and that do not change within a version, the basic user interface (S65).

### What it means for a design

- **Installability needs a manifest, icons and https, and nothing else.** The simplest safe design ships no service worker at all. That already gives install on Chrome and Edge on a desktop, Add to Dock on a Mac, and Home Screen install on a phone, with no new dependency and nothing that needs a licence.
- **If a service worker is added later, it caches the application shell only**: the built script, style, font and icon files, which are public and versioned by file name. It must never handle requests to the API, never cache a response that came with `no-store`, and never keep figures for offline use. An offline mode for confidential figures should not be offered; "you are offline" is the honest state.
- **Test the rule, do not trust it.** A browser test that signs in, visits pages with figures, then lists everything in the Cache interface and in IndexedDB and asserts none of it came from the API, is a cheap gate. So is a test that the API still answers `no-store`.
- **Sign-out should return `Clear-Site-Data` with `"cache"` and `"storage"`**, knowing that `"storage"` also unregisters a service worker (acceptable: it re-registers on next load). Avoid `"cookies"` unless the app owns its whole registered domain.
- **A recovery path is part of the feature**: a worker that can be told to unregister itself and delete its caches, and a runbook that does it. This is OWASP's requirement, and it matches the project's rule that a repeatable fix is a named runbook.
- **For IT, the install guide can offer one policy line** (the Edge force-install list) to put the app on every managed Windows and Mac device. Read the policy page in full first.
- Sign-in state stays in session storage (the library's default) or memory, never local storage, which is also what the project's security rule already says.

### Sources

- S60. "Making PWAs installable", MDN Web Docs (Mozilla), developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable, content repository main branch as of 2026-11-25 [full]
- S61. "Installing and uninstalling web apps", MDN Web Docs, developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing, as of 2026-11-25 [full, relevant sections]
- S62. "Cache" (interface reference), MDN Web Docs, developer.mozilla.org/en-US/docs/Web/API/Cache, as of 2026-11-25 [full, description]
- S63. "Clear-Site-Data header", MDN Web Docs, developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Clear-Site-Data, as of 2026-11-25 [full]
- S64. "Cache-Control header", MDN Web Docs, developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control, as of 2026-11-25 [full, no-store sections]
- S65. "Caching" (progressive web app guide), MDN Web Docs, developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching, as of 2026-11-25 [full, relevant sections]
- S66. "HTML5 Security Cheat Sheet", OWASP Cheat Sheet Series, cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html, master branch as of 2026-11-25 [full, storage and offline sections]
- S67. "Session Management Cheat Sheet", OWASP Cheat Sheet Series, cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html, as of 2026-11-25 [full, caching section]
- S68. "Revisiting Chrome's installability criteria", Chrome for Developers, developer.chrome.com/blog/update-install-criteria [summary]
- S69. "WebKit features in Safari 26.0", WebKit, webkit.org/blog/17333/webkit-features-in-safari-26-0/ [summary]
- S70. "Turn a website into an app in Safari on iPhone", Apple Support, support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios [summary]
- S71. "WebAppInstallForceList" (Microsoft Edge policy documentation), Microsoft Learn, learn.microsoft.com/deployedge/microsoft-edge-policies/webappinstallforcelist [summary]
- S72. "Use Progressive Web Apps in Microsoft Edge" (2025-10-15) and "Get started developing a PWA" (2025-10-09), Microsoft Learn, learn.microsoft.com/microsoft-edge/progressive-web-apps/ux [full, relevant sections]

---

## 6. A Teams personal tab app

### What the documentation says

**What a Teams app is.** The package is a zip holding a manifest file and two icons (a colour one and an outline one). Teams does not host the app; it loads the app's own https pages (S76). A personal tab is declared as a static tab with personal scope and a content address (S81, S79).

**Framing.** A tab page is shown inside a frame, so the app's pages must permit framing by the Microsoft hosts through the `frame-ancestors` directive of the content security policy. The current host list is `*.cloud.microsoft` (described as the new address for all hosts), `teams.microsoft.com` and `*.teams.microsoft.com`, `*.microsoft365.com` and `*.office.com`, and the Outlook web hosts. Every page must be https, the page must load the Teams client library and call its initialize function or nothing is displayed, and sign-in pages do not render inside a frame, so sign-in cannot be a redirect of the tab (S75).

**Single sign-on, two models.** The older model has the tab ask Teams for a token, which then needs an API registration with an exposed scope, the Teams client applications pre-authorized, a manifest entry, and a server-side on-behalf-of exchange for any Graph call; that token only covers a few basic scopes (S74). The newer model, nested app authentication, is described by Microsoft as simpler: the tab uses only the MSAL browser library, tokens are issued to the app's own registration, incremental consent works, the host need not be pre-authorized, and no middle tier is needed. It requires one more single-page redirect address of the form `brk-multihub://<the app's domain>` (origin only), the Teams library initialized before MSAL, and the nestable public client. Microsoft recommends still putting the app id and default resource in the manifest so an administrator can approve the permissions in the Teams admin centre (S73).

**Beyond Teams.** With manifest version 1.13 or later and the Teams client library 2.19.0 or later, the same personal tab also runs in Outlook and the Microsoft 365 app (S79).

**Manifest version.** Microsoft's schema reference is reported to list 1.28 as generally available (May 2026) with 1.29 also listed (S80, summary). Microsoft's public schema repository today holds schema files up to 1.31, and that file fixes the manifest version to the string "1.31" and includes static tabs, valid domains, the web application information block and a nested app authentication block inside it (S81, observed). The two do not agree on what "current" is, so a version must be chosen and pinned, not assumed.

**Publishing inside one organisation.** An app for internal use does not go to the public store. It is published to the organisation, which needs the Teams administrator's approval; availability is then controlled by admin policies (S77). The reported steps in the Teams admin centre are: upload or approve the app under Manage apps, publish it, and optionally pin it for everyone or for a group with an app setup policy; policy changes can take hours to apply (S82, summary). Uploading a custom app for oneself or a small group is a separate, lighter path used for testing, and it depends on the organisation's policy allowing custom app upload (S78). The Developer Portal for Teams is the web tool for building a package and submitting it (S83).

**Cost.** No page read today states a fee for publishing a custom app to one's own organisation; the pages describe an approval step, not a purchase. Unconfirmed as a positive statement: that it is free of any licence beyond Teams itself. One line from the firm's Teams administrator settles it.

**Checking a package.** Microsoft's toolkit command line can validate a manifest against its schema and a package against validation rules. Whether that check works with no network is unconfirmed (S84, summary). The schema files themselves are public and can be pinned (S81).

### What it means for a design

- **The Teams app is the same web app with a thin wrapper**: a manifest, two icons, a route that initializes the Teams library, and the nested sign-in path. It is not a second front end, which keeps the no-duplication rule.
- **Use nested app authentication.** It needs no secret, no middle tier and no pre-authorization of Microsoft's clients, and it reuses the web app's registration with one added redirect address.
- **Framing is a deliberate, narrow relaxation.** The content security policy must name the Microsoft hosts in `frame-ancestors` when, and only when, the Teams connection is switched on. That makes it a configuration value tied to the connection's switch, with a test for both states (off: no framing allowed at all).
- **The package is a build output generated from the registry and the configuration**, validated in CI against a pinned schema file, with the chosen manifest version recorded in a decision record. Do not hand-edit it and do not chase "latest".
- **Publishing is a hand-off to the Teams administrator**: the install guide gives them the package, the permissions it will ask for and why, and the policy steps. The product cannot and should not do this itself.
- **Confirm with the firm**: that custom apps are permitted by policy, and that no licence beyond what the team already holds is involved.

### Sources

- S73. "Nested app authentication", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/concepts/authentication/nested-authentication, 2026-02-27 [full, relevant sections]
- S74. "SSO in Tab with Microsoft Entra ID", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/tabs/how-to/authentication/tab-sso-overview, 2023-01-17 [full, relevant sections]
- S75. "Requirements for building tabs", with its content security policy table, Microsoft Learn, learn.microsoft.com/microsoftteams/platform/tabs/how-to/tab-requirements, 2025-02-06 [full]
- S76. "Package your app", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/concepts/build-and-test/apps-package, 2026-05-08 [full, relevant sections]
- S77. "Overview: publish your agent or app", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/concepts/deploy-and-publish/apps-publish-overview, 2026-07-14 [full]
- S78. "Upload your custom app", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/concepts/deploy-and-publish/apps-upload, 2026-10-09 [full, relevant sections]
- S79. "Extend personal tab to Microsoft 365", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/m365-apps/extend-m365-teams-personal-tab, 2026-10-01 [full, relevant sections]
- S80. "Microsoft 365 app manifest schema reference", Microsoft Learn, learn.microsoft.com/microsoft-365/extensibility/schema/ [summary]
- S81. Teams app manifest schema file, version 1.31, Microsoft, github.com/microsoft/json-schemas (teams/v1.31/MicrosoftTeams.schema.json), present on 2026-11-25; versions 1.19 to 1.31 present, 1.32 absent [observed, file read]
- S82. "Manage agents and app setup policies in Microsoft Teams" and "Use the Teams App Submission API to submit and approve your custom apps", Microsoft Learn, learn.microsoft.com/microsoftteams/teams-app-setup-policies [summary]
- S83. "Teams Developer Portal overview", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/concepts/build-and-test/teams-developer-portal, 2026-10-19 [full, opening sections]
- S84. "Introduction to Microsoft 365 Agents Toolkit CLI", Microsoft Learn, learn.microsoft.com/microsoftteams/platform/toolkit/microsoft-365-agents-toolkit-cli [summary]

---

## 7. Power BI and Power Platform connection routes, and which need paid licences

### What the documentation says

**Power BI licences.** There are three per-user licences: Free, Pro and Premium Per User. A Free licence does not let someone view content others share, except when the content sits in a workspace on a Fabric capacity of size F64 or larger (or a Premium P capacity) and the person has a viewer role. On a smaller capacity every viewer needs Pro, Premium Per User or a trial. Creating and sharing content in a shared workspace needs Pro or Premium Per User, and an organisation that intends to use Power BI needs at least one person with such a licence (S85; S86, summary).

**Embedding reports in an internal app.** "Embed for your organization" has no licence of its own: each person who views needs the same licence they would need in Power BI itself, so Pro or Premium Per User unless the content is on F64 or larger, or a P capacity (S85; S87, summary).

**Reaching a private database.** Power BI's service reaches a database behind private networking through a virtual network data gateway or an on-premises data gateway. Azure Database for PostgreSQL is among the sources the virtual network gateway supports; a server created with virtual network integration cannot take a private endpoint as is; and sign-in with Microsoft Entra through a gateway to a source with public access blocked is reported to need extra setup (S88, summary). Unconfirmed: whether the gateway itself needs a paid licence beyond the Power BI licences above, and the exact Entra sign-in support of the PostgreSQL connector.

**Power Platform.** Previously read for the Microsoft 365 integration decision (2026-11-12): a custom connector is built from an OpenAPI 2.0 document, signs in with delegated Entra permissions, and using it from Power Apps or Power Automate needs a standalone Power Apps or Power Automate plan; a Copilot Studio licence is needed for whoever builds an agent and its tools. The licensing page still carries the date 2026-10-08. Read again today: Power Platform rights bundled with Microsoft 365 licences cover building apps inside Teams, and custom connectors are not supported in that Teams-only environment (S89).

### Which routes need a paid licence

| Route | Paid licence | Source |
|---|---|---|
| Charts and tables inside the product itself | None | Not a Microsoft route |
| Excel, Word and PowerPoint files generated by the product | None beyond the Microsoft 365 the team already uses | Not a Microsoft route |
| Power BI report shared in a workspace | Pro or Premium Per User for each author and each viewer, or a capacity of F64 or larger for viewers | S85 |
| Power BI report embedded in the product | The same as above for each viewer | S85, S87 |
| Power Apps or Power Automate calling the product's API through a custom connector | A standalone Power Apps or Power Automate plan per user | S89 and the earlier reading |
| Copilot Studio agent | A Copilot Studio licence for the maker | The earlier reading |
| Teams personal tab | No fee found; unconfirmed | Topic 6 |
| Installable web app | None | Topic 5 |

### What it means for a design

- **Everything a person on the team needs day to day can be delivered with no paid licence**: the web app, the installable form, the Teams tab (subject to the one confirmation) and the Office files. Power BI and Power Platform are additions for a firm that already holds the licences.
- **Model the paid routes as connections that are off by default** and say on the Connections page, in plain words, what each needs from the firm before it can be turned on. The product never assumes a licence exists.
- **A private database makes Power BI a networking project**, not a setting. If the firm wants Power BI, the install guide needs a gateway section, and IT decides between the two gateway types.
- **Which licences the firm holds is a question only the owner and IT can answer.** It is the single fact in this topic the build cannot settle, and under the project's rules a new paid licence is on the ask-first list.

### Sources

- S85. "Understand Microsoft Fabric licenses and capacity", Microsoft Learn, learn.microsoft.com/fabric/enterprise/licenses, 2026-06-15 [full, licence and capacity sections]
- S86. "Power BI service features by license type", Microsoft Learn, learn.microsoft.com/power-bi/fundamentals/service-features-license-type [summary]
- S87. "Power BI usage scenarios: Embed for your organization", Microsoft Learn, learn.microsoft.com/power-bi/guidance/powerbi-implementation-planning-usage-scenario-embed-for-your-organization [summary]
- S88. "Use virtual network data gateway and data sources in Power BI" and "Virtual network data gateway FAQs", Microsoft Learn, learn.microsoft.com/data-integration/vnet/use-data-gateways-sources-power-bi [summary]
- S89. "Power Platform licensing FAQs", Microsoft Learn, learn.microsoft.com/power-platform/admin/powerapps-flow-licensing-faq, 2026-10-08 [full, Microsoft 365 rights and Teams environment questions]

---

## 8. How well-run platforms present integrations to an administrator

### What public guidance says

**Connections are configuration, attached and detached without code changes.** The twelve-factor method treats every outside service as an attached resource reached through a locator held in configuration, so one can be swapped without a code change, and requires strict separation of configuration from code (the test: could the code be made public at any moment without exposing a credential) (S90).

**Connections as code, secrets by reference.** Grafana lets data sources be defined in version-controlled files or Terraform in place of its screens; sensitive fields sit in a separate secure block filled from environment variables; each definition can carry a version number so an older file cannot overwrite a newer one; and its PostgreSQL guide tells administrators to connect with a database user that can only read (S91, S92, S93). Azure Data Factory's linked services reference a credential in Key Vault and fetch it at run time with the factory's managed identity, so the credential never sits in the definition (S94). Container Apps and App Service do the same for application settings (S50, S54).

**"Test connection" is a privileged action, and mature tools treat it as one.** Apache Airflow ships with test connection disabled by default across its screens, interface and command line "for security reasons", and advises not enabling it until only highly trusted users can edit connections. It notes the test runs from the server, so it is subject to the server's outbound network rules, and that it is not available for connections held in an external secrets store (S95). Airflow looks a connection up in the secrets store first, before environment variables or its own database (S96). OWASP's guidance on server-side request forgery explains why: any feature that makes the server call an address is safe only when the destination comes from an allow-list of known systems, never from user input (S97).

**Health checks: shallow and deep.** Microsoft's Health Endpoint Monitoring pattern separates shallow checks (the process answers; used for liveness, so a dependency outage does not cause restarts) from deep checks (the dependencies needed to serve; used for readiness). Optional dependencies should not take an instance out of service; report a degraded state for them. Give each dependency its own timeout, keep checks read-only, run synthetic transactions on isolated test accounts, and consider caching a status that is expensive to compute. The pattern page was reported updated in September 2026 (S98, summary).

**Secrets management.** OWASP: centralize and standardize; least privilege on each secret; automate; audit every access; and keep metadata for each secret (who created it, what it is for, who to contact, when it must be rotated). It also says a secrets process must be easy to use or people route around it: clear documentation, clear error messages, self-service steps (S99).

**A kill switch is a feature flag.** Azure App Configuration describes its simplest flag type as an instant kill switch that disables a misbehaving feature or dependency in seconds without redeploying (S100).

**Say what each permission is for.** Microsoft's guidance to builders of apps that ask for Graph permissions: document every permission in language a business reader can follow, with the use case and the effect of refusing it (S23).

### What it means for a design

A Connections page that a careful IT reviewer would recognise shows, for each connection, the same facts in the same order:

1. **What it is and what it is used for**, in one plain sentence.
2. **State**, one of a small fixed set (mock, off, connected, failing), derived from the registry, the switch and the last probe, never typed in by hand.
3. **What it needs**: the exact permissions (delegated or application, admin consent or not, why, what stops without it), the network path, and any licence the firm must hold.
4. **How it authenticates**: managed identity, or a vault reference shown by name. There is no field anywhere that accepts a secret, and no screen that can display one.
5. **How to connect it**: a guided hand-off (the consent address to open, the site grant to make, the package to give the Teams administrator), with a check the administrator can run afterwards.
6. **Test connection**, limited by rule: it probes only the connection as registered, takes no address or parameter from the browser, is open to the administrator role only, is rate-limited, is written to the audit log, and returns a short result (reachable, authorized, latency, checked at) with no business content. It is the same probe Integration Health runs on a schedule, so there is one probe per connection, not two.
7. **Health history**: last success, last failure with a plain reason, and anything with an expiry (a subscription, a certificate, a consent).
8. **The kill switch**, read on every call, with who switched it and when in the audit log.

And behind the page:

- **One registry is the source for everything**: the page, the production guard (no mock may be live in production), the health endpoints, the install guide and the connection guide. A document generated from the registry cannot drift from it; a test that regenerates the guides and fails on any difference keeps that true.
- **Each registry entry is declarative** (name, purpose, direction, adapter, mock, permissions, how it authenticates, probe, switch, runbooks, licence needed), so adding a server is one adapter and one entry.
- **Critical and optional connections are marked as such.** Only critical ones feed readiness. A failing optional connection shows as failing on the page and degrades one feature; it does not take the product down.
- **Every probe has its own timeout and is read-only.** A probe that would need to write uses a synthetic record on isolated test data.
- **Each connection lists its runbooks by name** (renew a subscription, rotate a certificate, switch off, re-run the probe), so the fix for a failing state is one named, tested action.

### Sources

- S90. "The Twelve-Factor App: III. Config" and "IV. Backing services", 12factor.net/config and 12factor.net/backing-services, repository master branch as of 2026-11-25 [full]
- S91. "Data sources", Grafana Labs documentation, grafana.com/docs/grafana/latest/datasources/, main branch as of 2026-11-25 [full, permissions and provisioning sections]
- S92. "Provision Grafana", Grafana Labs documentation, grafana.com/docs/grafana/latest/administration/provisioning/, as of 2026-11-25 [full, data source sections]
- S93. "Configure the PostgreSQL data source", Grafana Labs documentation, grafana.com/docs/grafana/latest/datasources/postgres/configure/, as of 2026-11-25 [full, permissions section]
- S94. "Store credentials in Azure Key Vault" (Azure Data Factory), Microsoft Learn, learn.microsoft.com/azure/data-factory/store-credentials-in-key-vault, 2025-04-28 [full, opening sections]
- S95. "Managing connections" (testing connections section), Apache Airflow documentation, airflow.apache.org/docs/apache-airflow/stable/howto/connection.html, main branch as of 2026-11-25 [full, section]
- S96. "Secrets backend", Apache Airflow documentation, airflow.apache.org/docs/apache-airflow/stable/security/secrets/secrets-backend/index.html, as of 2026-11-25 [full, lookup order]
- S97. "Server-Side Request Forgery Prevention Cheat Sheet", OWASP Cheat Sheet Series, cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html, as of 2026-11-25 [full, allow-list case]
- S98. "Health Endpoint Monitoring pattern", Azure Architecture Center, Microsoft Learn, learn.microsoft.com/azure/architecture/patterns/health-endpoint-monitoring [summary]
- S99. "Secrets Management Cheat Sheet", OWASP Cheat Sheet Series, cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html, as of 2026-11-25 [full, sections 2.2, 2.3, 2.11, 6.5]
- S100. "Understand feature management using Azure App Configuration", Microsoft Learn, learn.microsoft.com/azure/azure-app-configuration/concept-feature-management, 2026-08-12 [full, opening sections]

---

## What could not be confirmed today

Each needs a full read of the vendor's page before anything is built on it.

1. Microsoft Graph Bicep: the current extension version, and whether it can declare delegated permission grants and app role assignments (S17, S18 were summaries).
2. PostgreSQL sign-in with a managed identity: every detail in topic 4 (S56 was a summary), including how user-assigned identities are mapped and how Entra-only mode is enforced.
3. Whether the MSAL library for Node takes a managed identity assertion directly for the on-behalf-of exchange.
4. Chrome's and Safari's current install behaviour (S68 to S70 were summaries; MDN, read in full, agrees on the service worker point).
5. The Edge force-install policy's exact fields (S71 was a summary).
6. The current generally available Teams manifest version (the reference page and the schema repository disagree), the Teams admin centre steps (S82), and whether publishing a custom app inside one organisation carries any fee.
7. Whether the toolkit's manifest validation runs with no network (S84).
8. Power BI: the gateway's own licence terms and the PostgreSQL connector's Entra sign-in support through a gateway (S86 to S88 were summaries).
9. The Health Endpoint Monitoring pattern's own words (S98 was a summary).
10. Conditional Access, Privileged Identity Management and access reviews were not read today; the group-assignment licence condition (S4) was.

## What a design should take from this

1. **No secret is needed anywhere, and none should be accepted.** Public client for the web app, token validation only in the API, a managed identity as the API's credential where it must call Graph for the user, vault references for anything else, federation for the pipeline. The Connections page has no field for a secret.
2. **The install has two owners and so two steps**: Azure resources (subscription role, deployment stack) and Entra objects (directory role, cannot be in a stack or a what-if). A third, human step is admin consent, done from a link the guide provides.
3. **Bicep with local modules, one inherited parameters file, and snapshots** gives an install that is checked in the repository with no account: lint, build, and a golden file of predicted resources. Azure's own preflight and what-if stay with the firm's IT. Say plainly what the repository proves and what it does not.
4. **Preflight, install, verify**: tool versions, roles, providers and names before anything is created; then the deployment; then health endpoints and the canary. `azd` hooks are the documented place for the first and last.
5. **Least privilege for Microsoft 365 is concrete**: `Mail.ReadBasic` and `Calendars.ReadBasic` for metadata, `Mail.Read` only as a separate consent if bodies are summarised, delegated `Sites.Selected` with the firm naming the sites. All delegated; none needs an application permission.
6. **Background mail capture is the one place delegated access costs something** (a stored refresh token per person). Choose and record the option; do not let it arrive by default.
7. **Installable needs a manifest, icons and https. Ship no service worker**, or one that caches the application shell only and can be told to remove itself. API responses never enter browser storage, and a test proves it. Sign-out clears site data.
8. **The Teams app is a wrapper on the same web app**, signed in with nested app authentication, framed only by named Microsoft hosts and only when its switch is on, packaged by the build against a pinned schema, published by the firm's Teams administrator.
9. **Nothing a team member needs requires a paid licence**, with one item to confirm (Teams custom app). Power BI and Power Platform routes do, and Entra group assignment needs P1 or P2: these are connections that stay off, or preconditions stated in the guide, until the firm says what it holds.
10. **One declarative registry drives the page, the guard, the probes and the two guides.** State is derived, not entered. Test connection runs the registered probe only, for administrators only, audited, with nothing taken from the browser.
11. **Critical connections feed readiness; optional ones degrade a feature.** Every probe has its own timeout and is read-only.
12. **Everything with an expiry is a runbook and a line on the page**: Graph subscriptions (under 7 days for mail and calendar, under 30 for files and lists), certificates, consents.
13. **What only the owner or the firm's IT can answer**: which licences the firm holds (Entra ID P1 or P2, Power BI, Power Platform), whether custom Teams apps are allowed, whether a development tenant will exist, and which sites and mailboxes are in scope.
