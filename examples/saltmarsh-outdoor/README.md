# Saltmarsh Outdoor Co.

Saltmarsh is a fictional online outdoor-gear retailer with a six-person warehouse in Biddeford, Maine. It uses Plinth for mailed-in gear repairs and custom fittings. The storefront still handles purchases and inventory. Accepted service quotes stay frozen in Plinth and customers sign in to see their own service jobs.

## Use the example

From a company checkout, apply the example branding and launch locally.

```sh
cp examples/saltmarsh-outdoor/branding.json src/branding.json
rer dev
```

Open the private local owner sign-in and finish setup if prompted. Under **Jobs → Custom fields and saved views → Define a custom field**, select **Jobs** and **Text**. Enter **Warehouse intake reference**, check **Show on the job form, cards and search for authorized office users**, and enter `active` under **Required at stages**. The [field definition](intake-field.json) contains the equivalent API payload. If using the API, add `expected_version` from `GET /api/plinth/reports/schema`, then post to `/api/plinth/reports/fields`.

1. Create **Rain shell zipper repair** for a sample customer with intake reference `BID-RMA-1042`. Return to **Jobs**, find the reference on the card and search for `RMA-1042`.
2. In **Custom fields and saved views**, save a Jobs view with **Warehouse intake reference** selected under **Columns**. Add a **Contains text** filter for `RMA-1042`, run the view and download its CSV.
3. Create **Paddle jacket fitting** before its return arrives and leave the intake reference blank. Prepare a quote and try to record acceptance. Plinth asks for the reference before activating the service job. When the return is scanned, enter `BID-RMA-1043` in **Record fields and stage** and retry the acceptance. This gives the warehouse a traceable intake record before work is authorized.

The name, colour, customer copy and field rule are specific to this example. The [adaptation guide](../../docs/ADAPTING.md) explains the reusable settings and their visibility.
