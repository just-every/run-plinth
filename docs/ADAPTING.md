# Adapt an installation

Use a company checkout and start from the [local launch guide](../RUN-LOCALLY.md). The [Saltmarsh example](../examples/saltmarsh-outdoor/README.md) uses Plinth to track customer service jobs with a warehouse intake step.

## Name, colour and customer copy

Set `name` and `primaryColor` in `src/branding.json`, or use `APP_NAME` and `PRIMARY_COLOR` in the installer's setup answers. Use a six-digit hex colour. The installed Lobby, sign-in and workspace use this name and the primary actions use the accent colour. The Lobby credits Plinth and links to the public seed site.

Add any of these optional strings to `src/branding.json`. Setup preserves them when it updates the name and colour.

| Key | Where it appears |
| --- | --- |
| `lobbyPurpose` | Lobby after the owner account is claimed. Include `{deployment}` where the company name should appear. |
| `jobsLead` | Jobs page introduction for both staff and signed-in customers. |
| `clientJobsEmpty` | Customer guidance when there are no shared jobs. |

Apply source changes before `rer dev`, or stop and restart a running checkout. The [Run site](../README.md#run-site-and-guides) is the seed's public marketing and documentation site. Its construction examples and product terminology live under `src/site/`.

## Track a company-specific value

As owner or administrator, open **Jobs → Custom fields and saved views → Define a custom field**, choose **Jobs**, enter a name and type, then check **Show on the job form, cards and search for authorized office users**. Existing field definitions stay in reports unless you opt them in. Add a value during **Create a job**. Use **Record fields and stage** in the same reporting panel to add a value to an earlier job or correct one.

The Jobs search matches visible values as well as native job details. Customers and agents can't read or search the custom values. Office users still need current job access and report visibility. Money fields additionally require financial visibility.

For an export, use **Save a filtered view** with **Jobs** as the record scope. Select your field under **Columns** and add an **Equals** or **Contains text** filter if needed. Open the saved view and download its scoped CSV, PDF or XLSX. Use a view of current records for custom values.

For a signed-in office integration, read `GET /api/plinth/reports/schema` for the definition version and field IDs. `POST /api/plinth/reports/fields` accepts `expected_version`, `record_scope`, `name`, `type`, `show_on_jobs`, and `required_at_stages`. Supply a stable `id` to repeat an adaptation or to update an existing definition with the current version. `GET /api/plinth/jobs` exposes permitted definitions in `job_fields` and saved values on each row in `custom_fields`. Send `custom_fields` as an object keyed by those field IDs in `POST /api/plinth/jobs`. Definition validation, the job insert and custom value writes share the job's atomic creation boundary. These routes use a native signed-in session and same-origin writes.

## Decide when a value becomes required

Use **Required at stages** on the field definition. For a job field, `active` requires a value when a manager records quote acceptance. `construction` also applies to schedule publication, qualifying bookings and schedule-template application. A field required at `active` can be blank on initial creation so intake and approval can happen separately. When a transition is refused, fill the field in **Record fields and stage**, then retry the transition with the current job version. Required fields add a gate to the existing approval flow and leave the approval authority with the same people.
