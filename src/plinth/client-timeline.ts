import { requireJobManager } from './auth'
import { invoiceRows } from './invoice-model'
import { jobRequest } from './job-request'
import { need, stamp, text, type Actor, type Job } from './model'
import { portalEnabled } from './portal-policy'
import { clientSelections } from './selection-model'
import { transaction } from './store'
import { wallClock } from './time-zone'
import { searchTimeline, type TimelineEntry, type TimelineKind, type TimelineReply } from './timeline-model'

/** This is the household view for both audiences. Only these explicit fields enter the timeline and its search. */
function publishedEntries(job: Job): TimelineEntry[] {
 const entries: TimelineEntry[] = []
 const jobDate = (instant: string) => wallClock(Date.parse(instant), job.time_zone ?? 'UTC').date
 if (portalEnabled(job, 'client', 'photos')) {
  for (const log of job.diary) {
   if (log.status === 'published') entries.push({
    kind: 'diary', id: log.id, date: log.date, title: 'Daily log', summary: log.note, replies: [],
   })
  }
 }
 if (portalEnabled(job, 'client', 'selections')) {
  for (const selection of clientSelections(job)) {
   const revision = selection.revisions.at(-1)!
   const choice = revision.signature?.option.name
   entries.push({
    kind: 'selection', id: selection.id, date: jobDate((revision.presented_by ?? revision.prepared_by).at),
    title: `${revision.room} · ${revision.category}`,
    summary: choice ? `Selected: ${choice}` : `Options: ${revision.options.map(option => option.name).join(', ')}`,
    replies: [],
   })
  }
 }
 if (portalEnabled(job, 'client', 'billing')) {
  for (const invoice of invoiceRows(job)) {
   const issued = invoice.issued
   if (invoice.status === 'issued' && issued) entries.push({
    kind: 'invoice', id: invoice.id, date: jobDate(issued.issued_by.at),
    title: `Invoice ${issued.number}`, summary: issued.description, replies: [],
   })
  }
 }
 return entries.sort((a, b) => b.date.localeCompare(a.date))
}

type ReplyRow = TimelineReply & { record_kind: TimelineKind; record_id: string }
const entryKey = (kind: string, id: string) => `${kind}/${id}`

/** Invoked after jobOf has authorized the current client or assigned office member on this job. */
export async function clientTimelineResponse(request: Request, db: D1Database, job: Job, actor: Actor, parts: string[], clock: number) {
 if (parts[2] !== 'timeline') return null
 need(!actor.agent_door && actor.role !== 'agent', 'A person reads and replies to the client timeline', 403, 'human_required')
 need(!actor.permissions, 'This role does not include the client timeline', 403, 'forbidden')
 if (actor.role !== 'member') requireJobManager(actor)

 const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
 const entries = publishedEntries(job)
 if (parts.length === 3 && request.method === 'GET') {
  const byRecord = new Map(entries.map(entry => [entryKey(entry.kind, entry.id), entry]))
  if (byRecord.size) {
   const results = await db.prepare(`SELECT id, record_kind, record_id, author, audience_role, created_at, body
     FROM pl_timeline_replies WHERE job_id=? ORDER BY sequence`).bind(job.id).all<ReplyRow>()
   for (const { record_kind, record_id, ...reply } of results.results) {
    byRecord.get(entryKey(record_kind, record_id))?.replies.push(reply)
   }
  }
  const query = new URL(request.url).searchParams.get('q') ?? ''
  return Response.json({ entries: searchTimeline(entries, query) }, { headers })
 }

 need(parts.length === 6 && parts[5] === 'replies', 'Timeline route not found', 404, 'not_found')
 need(request.method === 'POST', 'Method not allowed', 405, 'method_not_allowed')
 const entry = entries.find(entry => entry.kind === parts[3] && entry.id === parts[4])
 need(entry, 'Timeline record not found', 404, 'not_found')
 const input = await jobRequest(request, 32_000)
 const by = stamp(actor)
 const reply: TimelineReply = {
  id: crypto.randomUUID(), author: by.name, audience_role: actor.role === 'member' ? 'client' : 'builder',
  created_at: by.at, body: text(input.body, 'Reply', 4000),
 }
 await transaction(db, actor, job, [
  db.prepare(`INSERT INTO pl_timeline_replies(id, job_id, record_kind, record_id, author, audience_role, created_at, body)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?)`).bind(reply.id, job.id, entry.kind, entry.id, reply.author, reply.audience_role, reply.created_at, reply.body),
 ], clock, { action: 'timeline.reply', subject_kind: entry.kind, subject_id: entry.id, detail: { reply_id: reply.id } })
 return Response.json({ reply }, { status: 201, headers })
}
