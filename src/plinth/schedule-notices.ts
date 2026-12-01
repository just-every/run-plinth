import { stamp, type Actor, type Job, type Schedule, type Stamp } from './model'
import { portalEnabled } from './portal-policy'
import { scopeContact } from './scope-contacts'

type Dates = Pick<Schedule, 'start' | 'end'>
interface Recipient {
 person_id: string
 email: string
 subcontract_ids: string[]
 acknowledged_by?: Stamp
}
export interface ScheduleNotice {
 id: string
 task_id: string
 revision: number
 description: string
 trade: string
 before: Dates
 after: Dates | null
 published_by: Stamp
 recipients: Recipient[]
}

const dates = ({ start, end }: Dates): Dates => ({ start, end })
export function latestScheduleNotices(job: Job) {
 return new Map((job.schedule_notices ?? []).map(notice => [notice.task_id, notice]))
}

const activeMember = (db: D1Database, email: string) => db.prepare(
 "SELECT id FROM oa_operators WHERE lower(email)=? AND role='member' AND status='active'"
).bind(email).first<{ id: string }>()

export async function currentNoticeScope(db: D1Database, job: Job, notice: ScheduleNotice, recipient: Recipient) {
 const task = job.schedules.find(task => task.id === notice.task_id)
 if (!task || task.trade.toLowerCase() !== notice.trade.toLowerCase() || !portalEnabled(job, 'subcontractor', 'schedule')) return false
 for (const id of recipient.subcontract_ids) {
  if (await scopeContact(db, job, recipient.email, id, task.trade)) return true
 }
 return false
}

/** Record the published slot and its recipients on the same job write as the schedule. */
export async function recordScheduleNotice(db: D1Database, job: Job, actor: Actor, before: Schedule, after: Schedule) {
 if (before.status !== 'booked' || before.milestone) return
 const cancelled = after.status === 'cancelled'
 if (!cancelled && Date.parse(before.start) === Date.parse(after.start) && Date.parse(before.end) === Date.parse(after.end)) return
 const invitations = job.trade_invitations?.filter(invitation => invitation.task_id === before.id) ?? []
 if (!invitations.length) return
 const notice: ScheduleNotice = {
  id: crypto.randomUUID(), task_id: after.id, revision: after.revision ?? 0,
  description: after.description, trade: after.trade, before: dates(before), after: cancelled ? null : dates(after),
  published_by: stamp(actor), recipients: [],
 }
 if (portalEnabled(job, 'subcontractor', 'schedule')) {
  const scopes = new Map<string, Set<string>>()
  for (const invitation of invitations) {
   const ids = scopes.get(invitation.email) ?? new Set<string>()
   ids.add(invitation.subcontract_id)
   scopes.set(invitation.email, ids)
  }
  for (const [email, ids] of scopes) {
   const member = await activeMember(db, email)
   if (!member) continue
   const subcontract_ids: string[] = []
   for (const id of ids) {
    if (await scopeContact(db, job, email, id, after.trade)) subcontract_ids.push(id)
   }
   if (subcontract_ids.length) notice.recipients.push({ person_id: member.id, email, subcontract_ids })
  }
 }
 ;(job.schedule_notices ??= []).push(notice)
}

export async function builderScheduleNotices(db: D1Database, job: Job) {
 return (await Promise.all([...latestScheduleNotices(job).values()].map(async notice => {
  const { id, description, before, after, revision } = notice
  const recipients = await Promise.all(notice.recipients.map(async recipient => {
   const active = (await activeMember(db, recipient.email))?.id === recipient.person_id && await currentNoticeScope(db, job, notice, recipient)
   return { email: recipient.email, acknowledged_by: recipient.acknowledged_by, active }
  }))
  return { id, description, before, after, revision, recipients }
 }))).filter(notice => notice.recipients.length)
}
