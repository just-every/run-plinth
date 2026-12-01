# Give a teammate access to specific jobs

Sign in as the owner and open **People & access → Roles and job assignments → Invite staff to assigned jobs**. Choose a preset, select the jobs, then send the scoped invitation. The account starts with the saved assignment when the person accepts. An empty job selection grants access to zero jobs.

For a narrower role, first open **Custom roles**, copy an assigned-job preset, and switch off unnecessary actions and financial visibility. Save it, then select it in the invitation form. A role copied from Administrator is installation-wide and does not appear in the scoped invitation form. The separate **Send an invitation** card is for clients and full administrators.

Pending invitations appear under **Roles and job assignments**. Reissue a scoped invitation for the same email to replace a pending link and its assignment. After acceptance, use **Save role** on the existing teammate. Changing a shared custom role changes access for everyone who uses it. The owner can cancel a pending invitation through `POST /auth/invite/cancel` with its `operatorId`.

With a configured hosted mail provider, the recipient follows the invitation in a separate browser session. To rehearse locally without email, run `rer dev --as admin` once to create the synthetic administrator, then switch back to the owner. Assign the synthetic administrator a role and jobs before opening their persona again. This exercises scoped access against real local data. The automated roles test also exercises the invitation and confirmation with a synthetic mail provider.

As the teammate, open the assigned job and any shared saved view, then confirm an unassigned job is inaccessible even by direct link. Check that the team controls and a write outside the role are refused. Reports and downloads recheck current job assignments on every request.
