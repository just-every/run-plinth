import { find, need, type Actor, type Input, type Job } from './model'
import { decideProposal, presentProposal, proposalMembers, proposalOffice, proposals, proposalView } from './quote-proposals'
import type { ProposalView } from './quote-proposal-model'
import { saveJob } from './store'

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' }
const actions = ['present', 'sign', 'decline', 'request-revision']
export async function quoteProposalResponse(request: Request, db: D1Database, actor: Actor, previous: Job, parts: string[], clock: number, readBody: (request: Request) => Promise<Input>) {
 if (parts[2] !== 'quotes') return null
 const list = parts.length === 4 && parts[3] === 'proposals'
 const action = parts.length === 5 ? parts[4]! : ''
 if (!list && action !== 'document.html' && !actions.includes(action)) return null

 const client = actor.role === 'member' && !actor.agent_door
 if (!client) proposalOffice(actor)
 const visible = proposals(previous).filter(row => !client || row.document.signers.some(signer => signer.id === actor.id))
 if (request.method === 'GET' && list) {
  const signers = !client && previous.status === 'quoting'
   ? (await proposalMembers(db, previous)).map(({ id, name, email }) => ({ id, name, email })) : []
  return Response.json({ proposals: visible.map(row => proposalView(previous, row)), person_id: actor.id, signers }, { headers })
 }
 if (request.method === 'GET' && action === 'document.html') {
  const row = proposalView(previous, find(visible, parts[3]!))
  need(row.status === 'signed', 'The signed copy is available after all designated clients sign', 409, 'proposal_unsigned')
  return new Response(signedProposalHtml(row), { headers: {
   ...headers, 'content-type': 'text/html; charset=utf-8', 'content-disposition': 'attachment; filename="plinth-signed-proposal.html"',
   'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  } })
 }
 need(request.method === 'POST' && actions.includes(action), 'Method not allowed', 405, 'method_not_allowed')
 const input = await readBody(request)
 need(input.expected_version === previous.version, 'Job changed. Reload before deciding.', 409, 'stale_version')
 const job = structuredClone(previous)
 const id = parts[3]!
 let row, writes
 if (action === 'present') {
  ;({ row, writes } = await presentProposal(db, job, actor, id, input))
 } else {
  find(visible, id)
  row = find(proposals(job), id)
  writes = await decideProposal(db, job, actor, row, action, input)
 }
 await saveJob(db, actor, previous, job, writes, clock)
 return Response.json({ version: job.version, record: proposalView(job, row) }, { headers })
}

const escape = (value: string | number) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function signedProposalHtml(row: ProposalView) {
 const { document, digest, signatures, signed_at } = row
 const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: document.currency, currencyDisplay: 'code' }).format(cents / 100)
 const terms = (title: string, items: string[]) => items.length ? `<h2>${title}</h2><ul>${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signed fixed-price proposal</title><style>body{font:16px system-ui;margin:2rem auto;padding:0 1rem;max-width:48rem;color:#172b36}table{width:100%;border-collapse:collapse}td,th{text-align:left;vertical-align:top;padding:.5rem;border-bottom:1px solid #bbb}p,li{white-space:pre-wrap;overflow-wrap:anywhere}</style></head>
<body><header><p>${escape(document.company)}</p><h1>Signed fixed-price proposal · Revision ${document.revision}</h1></header>
<h2>${escape(document.job_name)}</h2><p>${escape(document.address)}</p>
<p>Presented by ${escape(document.presented_by.name)} at ${escape(document.presented_by.at)}. Expiry ${escape(document.expires_at)}.</p>
<table><thead><tr><th scope="col">Scope</th><th scope="col">Quantity</th><th scope="col">Fixed price</th></tr></thead>
<tbody>${document.lines.map(line => `<tr><td>${escape(line.description)}</td><td>${escape(line.quantity)} ${escape(line.unit ?? '')}</td><td>${money(line.total_cents)}</td></tr>`).join('')}</tbody>
<tfoot><tr><th scope="row" colspan="2">Total</th><td>${money(document.total_cents)}</td></tr></tfoot></table>
${document.notes ? `<h2>Terms</h2><p>${escape(document.notes)}</p>` : ''}
${terms('Inclusions', document.inclusions)}${terms('Exclusions', document.exclusions)}
<h2>Electronic signatures</h2><p>Completed at ${escape(signed_at!)}.</p>
<ul>${signatures.map(signature => `<li><strong>${escape(signature.signed_by.name)}</strong> · ${escape(signature.signed_by.at)}<br>${escape(signature.consent)}<br>Account ${escape(signature.signed_by.id)}</li>`).join('')}</ul>
<p>Quote ID ${escape(document.quote_id)}<br>Document SHA-256 ${escape(digest)}</p></body></html>`
}
