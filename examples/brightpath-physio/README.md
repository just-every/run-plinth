# Brightpath Physio

Brightpath is an invented group of 30 practitioners in Headingley, Chapel Allerton, Horsforth and Leeds City Centre. The facilities team uses this copy for work such as servicing treatment plinths, replacing flooring and tracking contractor sign-off. The example uses synthetic facilities records and the `Europe/London` job time zone.

## Brand a company fork

Apply the example from the root of your company checkout before setup:

```sh
git apply --check examples/brightpath-physio/branding.patch
git apply examples/brightpath-physio/branding.patch
rer dev
```

The patch uses the seed's existing `src/branding.json` for the name and teal colour and `src/identity.ts` for the Lobby copy. The installed rail label and primary button styles have no installation setting in the base seed, so the patch edits those source lines in the company checkout. Commit the applied business changes in that checkout and refresh the edition source lock. Finish owner setup to see the customer-facing Lobby copy, then review sign-in and the workspace.

## Set up facilities intake and reporting

1. As owner, open **Jobs → Custom fields and saved views → Define a custom field**. Use the **Jobs** scope. Create a **Text** field named **Responsible clinic**, and enter `active` under **Required at stages**.
2. Create a job such as **Headingley equipment service**, using `facilities@example.test` and `Europe/London`. As the second step of intake, return to **Custom fields and saved views → Record fields and stage**, select that job, enter **Headingley** and save its record fields. Use one of the four clinic names consistently. The field is free text. The native **Create job** form creates the draft, then the report form saves the clinic.
3. Prepare the contractor's quote. On a test draft with the clinic blank, recording acceptance is refused. Fill it in and record the actual acceptance with its reference. The required-at-`active` rule prevents activation before facilities staff have identified the responsible clinic.
4. In **Save a filtered view**, choose all authorized job records, add **Responsible clinic equals Headingley**, and select **Responsible clinic** and **Job status**. Name it **Headingley work** and save it as **Shared with office users under their current grants**. Click the saved view to list and search by clinic, then choose **Download scoped CSV**. The global Jobs search covers native job details. Use the saved view for clinic searches.

The application stores the field definition, values and view in D1. The [settings file](settings.json) gives equivalent request bodies for `POST /api/plinth/reports/fields`, `POST /api/plinth/reports/views` and `POST /api/plinth/roles`. Read `GET /api/plinth/reports/schema` for the field definition version. A new view uses `expected_version: 0`. To set the field, read `GET /api/plinth/reports/values/job/<job-id>` and PUT using that record's version and `values: {"brightpath.clinic":"Headingley"}`. If you define the field in the UI, use the ID from the schema response. These calls need the current owner session and matching Origin.

## Add a clinic coordinator

In **People & access → Custom roles**, copy **Project manager** as **Clinic coordinator**. Keep **Schedule view** and **Reports view** and switch off the rest of the enabled actions, including financial visibility. Leave the purchase order approval limit at zero. Under **Roles and job assignments**, invite the coordinator with just **Headingley equipment service**. Confirm in a separate session that the coordinator can see and export that entry, while the second Headingley job stays outside their assignment. Try opening the second job directly and preparing a quote on the assigned job. Both should be refused. For the local persona procedure, see [Team access](../../docs/TEAM-ACCESS.md).

For a recovery drill, attach an equipment-tag photo, export the installation, and follow [Backup and restore](../../docs/BACKUP-RESTORE.md). Check the clinic value, quote acceptance, the saved filter, the image bytes and the coordinator's assignment on the receiving copy. Then follow [Upgrade an adapted checkout](../../docs/UPGRADING.md) to rehearse a seed release with the same records.

In the rehearsal from pre-release commit `1fd27e7` to `v0.1.0`, the Brightpath files and upstream source changes merged cleanly. A separate test with a simulated upstream edit to the same Lobby line produced conflicts in `src/identity.ts` and `sources.lock.json`. Resolve the wording in source first, then regenerate and check the lock.
