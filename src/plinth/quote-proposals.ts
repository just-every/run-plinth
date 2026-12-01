import { jobRef } from './audit'
import { requireJobManager } from './auth'
import { freezeOriginalBudget } from './budget'
import { company } from './company'
import { clientAccess } from './job-customers'
import { currencyOf, need, stamp, text, type Actor, type Input, type Job } from './model'
import { requirePortalFeature } from './portal-policy'
import { activateQuote, currentQuote, freezeQuoteBaseline } from './quotes'
import { holds } from './role-model'
import type { ProposalDocument, ProposalStatus, ProposalView, QuoteProposal } from './quote-proposal-model'

const consent = 'I agree to the fixed-price scope and terms shown here and consent to sign this exact proposal electronically.'
export const proposals = (job: Job) => job.quote_proposals ?? []

export function proposalStatus(job: Job, row: QuoteProposal): ProposalStatus {
 if (row.signed_at) return 'signed'
 if (row.decision) return row.decision.kind
 if (job.status !== 'quoting' || job.quotes.at(-1)?.id !== row.document.quote_id) return 'superseded'
 return Date.parse(row.document.expires_at) <= Date.now() ? 'expired' : 'presented'
}

export function proposalView(job: Job, row: QuoteProposal): ProposalView {
 const { plan, signer_versions, ...visible } = row
 return { ...visible, status: proposalStatus(job, row) }
}

export function proposalOffice(actor: Actor, present = false) {
 requireJobManager(actor)
 need(!actor.agent_door && !actor.credential_id, 'A signed-in builder is required', 403, 'human_required')
 if (present && actor.permissions) {
  need(actor.permissions.financial && holds({ permissions: actor.permissions.matrix }, 'budgets', 'approve'),
   'Current budget approval authority is required to present a proposal', 403, 'forbidden')
 }
}

type Member = { id: string; email: string; name: string; version: number }
export async function proposalMembers(db: D1Database, job: Job) {
 const { results } = await db.prepare("SELECT id,email,display_name AS name,version FROM oa_operators WHERE role='member' AND status='active' ORDER BY display_name,id").all<Member>()
 const allowed = await Promise.all(results.map(member => clientAccess(db, job, member.email)))
 return results.filter((_, index) => allowed[index])
}

function expiryGuard(db: D1Database, expires: string) {
 return db.prepare("INSERT INTO pl_guard(ok) SELECT CASE WHEN julianday(?) > julianday('now') THEN 1 ELSE 0 END").bind(expires)
}

function memberGuards(db: D1Database, members: QuoteProposal['signer_versions']) {
 return members.map(member => db.prepare(`INSERT INTO pl_guard(ok) SELECT CASE WHEN EXISTS(
  SELECT 1 FROM oa_operators WHERE id=? AND version=? AND role='member' AND status='active'
 ) THEN 1 ELSE 0 END`).bind(member.id, member.version))
}

export async function presentProposal(db: D1Database, job: Job, actor: Actor, id: string, input: Input) {
 proposalOffice(actor, true)
 requirePortalFeature(job, 'client', 'contracts')
 const quote = currentQuote(job, id)
 need(!proposals(job).some(row => row.id === id), 'Prepare a new quote revision before presenting again', 409, 'proposal_exists')
 need(Array.isArray(input.signer_ids) && input.signer_ids.length >= 1 && input.signer_ids.length <= 10, 'Choose one to ten client signers')
 const ids = input.signer_ids.map(value => text(value, 'Signer account', 100))
 const members = await proposalMembers(db, job)
 const signers = ids.map(signer => members.find(member => member.id === signer))
 need(new Set(ids).size === ids.length && signers.every(signer => signer !== undefined),
  'Choose distinct, currently authorized client accounts', 403, 'proposal_signer')
 const expires = text(input.expires_at, 'Expiry instant', 24)
 const instant = Date.parse(expires)
 need(Number.isFinite(instant) && new Date(instant).toISOString() === expires && instant > Date.now(),
  'Choose a future expiry instant')
 const uncommitted = structuredClone(job)
 currentQuote(uncommitted, id).status = 'accepted'
 const budget = freezeOriginalBudget(uncommitted, actor, {
  budget: input.budget,
  schedule_choice: { kind: 'none', reason: input.no_tasks_reason },
 })
 const { allowances, commitment_plan, schedule } = budget
 need(schedule.kind === 'none', 'Online proposals use the separately planned schedule choice')
 const document: ProposalDocument = {
  format: 'plinth-fixed-price-proposal-v1',
  company: (await company(db))?.name ?? actor.name,
  job_name: job.name, address: job.address, quote_id: quote.id, revision: quote.revision,
  currency: currencyOf(job), total_cents: quote.total_cents,
  lines: quote.lines.filter(line => line.included !== false).map(({ description, quantity, unit, total_cents }) =>
   ({ description, quantity, ...(unit ? { unit } : {}), total_cents })),
  notes: quote.notes, inclusions: quote.inclusions ?? [], exclusions: quote.exclusions ?? [],
  expires_at: expires, presented_by: stamp(actor),
  signers: signers.map(({ id, name }) => ({ id, name })), consent,
 }
 const row: QuoteProposal = {
  id, document, digest: await jobRef(JSON.stringify(document)), signatures: [],
  plan: { allowances, commitment_plan, schedule },
  signer_versions: signers.map(({ id, version }) => ({ id, version })),
 }
 ;(job.quote_proposals ??= []).push(row)
 return { row, writes: [expiryGuard(db, expires), ...memberGuards(db, row.signer_versions)] }
}

export async function decideProposal(db: D1Database, job: Job, actor: Actor, row: QuoteProposal, action: string, input: Input) {
 need(actor.role === 'member' && !actor.agent_door && row.document.signers.some(signer => signer.id === actor.id),
  'Only designated clients may decide this proposal', 403, 'proposal_signer')
 need(input.digest === row.digest, 'Review the exact proposal before deciding', 409, 'proposal_digest')
 const status = proposalStatus(job, row)
 need(status === 'presented', `This proposal is ${status}`, 409, 'proposal_' + status.replaceAll(' ', '_'))
 const writes = [expiryGuard(db, row.document.expires_at)]
 if (action !== 'sign') {
  row.decision = { kind: action === 'decline' ? 'declined' : 'revision requested', by: stamp(actor), reason: text(input.reason, 'Decision reason', 2000) }
  return writes
 }
 need(!row.signatures.some(signature => signature.signed_by.id === actor.id), 'You already signed this proposal', 409, 'proposal_already_signed')
 need(input.confirm === true && text(input.name, 'Signature name', 200) === actor.name,
  'Consent and your current account name are required')
 const members = await proposalMembers(db, job)
 need(row.signer_versions.every(signer => members.some(member => member.id === signer.id && member.version === signer.version)),
  'Signer access changed. Ask the builder to present a new revision.', 409, 'proposal_signer_changed')
 writes.push(...memberGuards(db, row.signer_versions))
 const signed_by = stamp(actor)
 row.signatures.push({ signed_by, document_digest: row.digest, consent: row.document.consent })
 if (row.signatures.length === row.document.signers.length) {
  row.signed_at = signed_by.at
  activateQuote(job, actor, currentQuote(job, row.id), {
   method: 'electronic signature', evidence: 'Plinth proposal ' + row.digest,
   client_email: actor.email, recorded_by: signed_by,
  })
  const { schedule, ...budget } = row.plan
  freezeQuoteBaseline(job, actor, { schedule_choice: schedule, budget })
 }
 return writes
}
