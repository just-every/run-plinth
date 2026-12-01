import { currencyOf, need, type Actor, type Job } from './model'
import { parseFieldValues, type ReportValues } from './report-field-model'
import { reportColumns, reportScopeAllowed } from './report-records'
import { fieldConfig, reportAudit } from './report-store'

export type JobListItem = Job & { custom_fields?: ReportValues }

async function jobFields(db: D1Database, actor: Actor) {
 if (actor.agent_door || !reportScopeAllowed(actor, 'job')) return []
 const { fields } = await fieldConfig(db)
 const allowed = new Set(reportColumns(fields, 'job', actor).map(column => column.id))
 return fields.filter(field => field.record_scope === 'job' && field.show_on_jobs && allowed.has(field.id))
}

/** Enrich an already authorized job list with only its visible, opted-in fields. */
export async function projectJobFields(db: D1Database, actor: Actor, jobs: JobListItem[]) {
 const fields = await jobFields(db, actor)
 if (!fields.length) return { jobs }
 const rows = jobs.length ? (await db.prepare("SELECT record_id,data FROM pl_report_values WHERE record_scope='job'")
  .all<{ record_id: string; data: string }>()).results : []
 const valuesByJob = new Map(rows.map(row => [row.record_id, row.data]))
 const projected = jobs.map(job => {
  const data = valuesByJob.get(job.id)
  if (!data) return job
  const saved: ReportValues = JSON.parse(data)
  const values = Object.fromEntries(fields.filter(field => Object.hasOwn(saved, field.id)).map(field => [field.id, saved[field.id]]))
  return { ...job, custom_fields: values }
 })
 return { jobs: projected, job_fields: fields, ...(actor.permissions && !actor.permissions.matrix.reports.edit ? { edit_job_fields: false } : {}) }
}

/** These writes share the new job's batch, authorization fence and installation clock. */
export async function newJobFieldWrites(db: D1Database, actor: Actor, job: Job, input: unknown) {
 if (input === undefined) return []
 need(reportScopeAllowed(actor, 'job') && (!actor.permissions || actor.permissions.matrix.reports.edit), 'Job fields are unavailable', 403, 'forbidden')
 const values = parseFieldValues(input, await jobFields(db, actor), 'job', currencyOf(job))
 const fieldIds = Object.keys(values)
 if (!fieldIds.length) return []
 return [db.prepare("INSERT INTO pl_report_values(record_scope,record_id,job_id,version,stage,data) VALUES('job',?,?,1,?,?)")
  .bind(job.id, job.id, job.status, JSON.stringify(values)),
 reportAudit(db, actor, 'values', null, { id: job.id, scope: 'job', version: 1, field_ids: fieldIds })]
}
