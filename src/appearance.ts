import branding from './branding.json'

type Branding = typeof branding & {
  lobbyPurpose?: string
  jobsLead?: string
  clientJobsEmpty?: string
}

const configured: Branding = branding
if (!/^#[0-9a-f]{6}$/i.test(configured.primaryColor)) {
  throw new Error('Set primaryColor in src/branding.json to a six-digit hex colour.')
}

export const appearance = {
  name: configured.name,
  primaryColor: configured.primaryColor,
  lobbyPurpose: configured.lobbyPurpose ?? '{deployment} keeps building jobs, site records and approved changes together.',
  jobsLead: configured.jobsLead ?? 'Keep the agreed scope, daily logs and the next pay app together.',
  clientJobsEmpty: configured.clientJobsEmpty ?? 'Your builder must use your sign-in email as the client on the job.',
}
