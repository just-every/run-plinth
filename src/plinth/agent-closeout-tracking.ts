import type { CloseoutDraft, CloseoutPacket, CloseoutSource } from './agent-closeout'
import { handoverState } from './handover-model'
import { need, stamp, text, type Actor, type Input, type Job, type Stamp } from './model'
import { prepareTodo } from './todo-actions'

type EvidenceReference = Omit<CloseoutSource, 'file' | 'evidence'>

export interface CloseoutFollowUp {
 draft_id: string
 todo_id: string
 reviewed_evidence: { requirement_id: string; source: EvidenceReference; by: Stamp }[]
 earlier_completions?: string[]
}

const draftRequirements = (packet: CloseoutPacket, draft: CloseoutDraft) =>
 packet.requirements.filter(requirement => draft.requirement_ids.includes(requirement.id))

const completedPackageIds = (job: Job) => handoverState(job).packages.filter(row => row.completion).map(row => row.id)

export async function assignFollowUp(db: D1Database, job: Job, actor: Actor, packet: CloseoutPacket, draft: CloseoutDraft, input: Input) {
 need((job.todos?.length ?? 0) < 500, 'A job supports up to 500 to-dos')
 const requirements = draftRequirements(packet, draft)
 const assignee = { kind: 'office', email: input.assignee_email }
 const todo = await prepareTodo(db, {
  title: 'Handover follow-up: ' + packet.title.slice(0, 220),
  notes: draft.message,
  due_at: input.due_at,
  tags: ['handover'],
  items: requirements.map(requirement => ({ title: requirement.title, assignee })),
 }, actor, job)
 const followUp: CloseoutFollowUp = { draft_id: draft.id, todo_id: todo.id, reviewed_evidence: [], earlier_completions: completedPackageIds(job) }
 const todos = job.todos ??= [], followUps = packet.follow_ups ??= []
 todos.push(todo)
 followUps.push(followUp)
 return followUp
}

export function reviewFollowUpEvidence(job: Job, actor: Actor, packet: CloseoutPacket, draft: CloseoutDraft, followUp: CloseoutFollowUp, sources: CloseoutSource[], input: Input) {
 need(input.confirm === true, 'Confirm review of this exact evidence')
 const requirementId = text(input.requirement_id, 'Requirement id', 100)
 const requirement = draftRequirements(packet, draft).find(row => row.id === requirementId)
 need(requirement, 'Requirement does not belong to this follow-up', 404, 'not_found')
 need(!requirement.source_keys.length && !followUp.reviewed_evidence.some(row => row.requirement_id === requirement.id), 'This requirement already has reviewed evidence', 409, 'immutable')
 const key = text(input.source_key, 'Source key', 200)
 const source = sources.find(row => row.key === key && row.kind === requirement.kind)
 need(source, 'Choose exact evidence of the required kind from this job', 404, 'closeout_source')
 need(input.source_revision_id === source.revision_id, 'Evidence changed; review the exact current source', 409, 'closeout_revision')
 const { file, evidence, ...reference } = source
 followUp.reviewed_evidence.push({ requirement_id: requirement.id, source: reference, by: stamp(actor) })
 // Record the completed package IDs at the review boundary without relying on wall-clock ordering.
 followUp.earlier_completions = completedPackageIds(job)
}

function sourceReference(job: Job, source: EvidenceReference) {
 const document = source.key.startsWith('document:') && handoverState(job).documents.find(row => row.id === source.record_id)
 const revision = document ? document.revisions.find(row => row.id === source.revision_id) : undefined
 return {
  key: source.key,
  revision_id: source.revision_id,
  reference: revision && document ? `${document.title} · revision ${revision.revision} · ${source.reference}` : source.reference,
  original_path: source.original_path,
 }
}

function trackingRow(job: Job, packet: CloseoutPacket, draft: CloseoutDraft, sources: CloseoutSource[], assignable: boolean) {
 const followUp = packet.follow_ups?.find(row => row.draft_id === draft.id)
 const todo = job.todos?.find(row => row.id === followUp?.todo_id)
 const requirements = draftRequirements(packet, draft).map(requirement => {
  const review = followUp?.reviewed_evidence.find(row => row.requirement_id === requirement.id)
  // An exact packet can retain mutable records such as punch attempts. The separate repair gates below use their live decisions.
  const evidence = review ? [review.source] : packet.sources.filter(source => requirement.source_keys.includes(source.key))
  const choices = evidence.length ? [] : sources.filter(source => source.kind === requirement.kind)
  return { id: requirement.id, title: requirement.title, evidence, reviewed_by: review?.by ?? (evidence.length ? packet.review?.by : undefined), choices }
 })
 const evidence = requirements.flatMap(requirement => requirement.evidence)
 const punchIds = new Set([
  ...packet.unresolved.filter(row => row.kind === 'punch').map(row => row.id),
  ...evidence.filter(source => source.key.startsWith('punch:')).map(source => source.record_id),
 ])
 const serviceIds = new Set([
  ...packet.unresolved.filter(row => row.kind === 'service').map(row => row.id),
  ...evidence.filter(source => source.key.startsWith('service:')).map(source => source.record_id),
 ])
 const punch = (job.punch?.issues ?? []).filter(row => punchIds.has(row.id))
 const service = (job.warranties?.cases ?? []).filter(row => serviceIds.has(row.id))
 const documents = evidence.filter(source => source.key.startsWith('document:'))
 const selections = evidence.filter(source => source.key.startsWith('selection:')).map(source => ({
  id: source.record_id,
  revision: job.selections?.find(row => row.id === source.record_id)?.revisions.find(row => row.id === source.revision_id)?.revision,
 }))
 const warranties = evidence.filter(source => source.key.startsWith('warranty:'))
 const ready = requirements.every(row => row.evidence.length && row.reviewed_by)
  && punch.length === punchIds.size && punch.every(row => row.status === 'accepted' && row.attempts.at(-1)?.review?.decision === 'accepted')
  && service.length === serviceIds.size && service.every(row => row.status === 'closed')
 // Older assignments retained the to-do and review stamps before completion IDs were recorded.
 const legacyBoundary = followUp && !followUp.earlier_completions && todo
  ? [todo.created_by.at, ...followUp.reviewed_evidence.map(review => review.by.at)].sort().at(-1)
  : undefined
 const packages = ready && followUp ? handoverState(job).packages.filter(row =>
  (!row.completion || (followUp.earlier_completions
   ? !followUp.earlier_completions.includes(row.id)
   : !!legacyBoundary && row.completion.by.at > legacyBoundary))
  && documents.every(source => row.documents.some(document => document.id === source.record_id && document.source.id === source.revision_id))
  && selections.every(source => row.selection_references.some(selection => selection.id === source.id && selection.revision === source.revision))
  && warranties.every(source => row.warranty_references.some(warranty => warranty.id === source.record_id))
  && punch.every(issue => row.punch_results.some(result => result.id === issue.id && result.status === 'accepted' && result.attempts === issue.attempts.length))
 ) : []
 const released = packages.filter(row => row.completion)
 const acknowledged = released.findLast(row => row.acceptance)
 const handover = acknowledged ?? released.at(-1) ?? packages.at(-1)
 return {
  packet_id: packet.id, packet_title: packet.title, digest: packet.digest, draft,
  can_assign: !followUp && assignable,
  todo: todo && { id: todo.id, title: todo.title, due_at: todo.due_at, assignees: [...new Set(todo.items.map(item => item.assignee.email))] },
  requirements: requirements.map(row => ({ ...row, evidence: row.evidence.map(source => sourceReference(job, source)), choices: row.choices.map(source => sourceReference(job, source)) })),
  punch: punch.map(({ id, title, status }) => ({ id, title, status })),
  service: service.map(({ id, description, status }) => ({ id, description, status })),
  handover: handover && { id: handover.id, title: handover.title, completed: !!handover.completion, acknowledged: !!handover.acceptance },
  closed: !!todo && !!acknowledged,
 }
}

export function closeoutTracking(job: Job, sources: CloseoutSource[], assignable: (packet: CloseoutPacket) => boolean) {
 return {
  version: job.version,
  follow_ups: (job.agent_closeout ?? []).flatMap(packet => {
   const canAssign = packet.drafts.length > 0 && assignable(packet)
   return packet.drafts.map(draft => trackingRow(job, packet, draft, sources, canAssign))
  }),
 }
}

export type CloseoutTracking = ReturnType<typeof closeoutTracking>
