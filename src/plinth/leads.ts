import { requireManager } from './auth'
import { contactMatches, prepareLeadJob } from './lead-conversion'
import { createLead, planLead, type Lead } from './lead-model'
import { DomainError, need, text, type Actor, type Input } from './model'
import { insertJob, readClock, transaction } from './store'

const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}
const json = (value: unknown, status = 200) => Response.json(value, {status, headers})

function leadQuery(db: D1Database, actor: Actor, id?: string) {
 return db.prepare(`
  SELECT data FROM pl_leads
  WHERE (? IS NULL OR id=?) AND (? IS NULL OR estimator_id=?)
  ORDER BY rowid DESC
 `).bind(id ?? null, id ?? null, actor.role === 'estimator' ? actor.id : null, actor.id)
}

async function getLead(db: D1Database, actor: Actor, id: string) {
 const row = await leadQuery(db, actor, id).first<{data:string}>()
 need(row, 'Lead not found', 404, 'not_found')
 return JSON.parse(row.data) as Lead
}

function estimators(db: D1Database) {
 return db.prepare(`
  SELECT o.id, o.display_name AS name FROM oa_operators o
  LEFT JOIN pl_team t ON t.operator_id=o.id
  WHERE o.status='active' AND o.role IN ('owner','admin')
   AND (t.operator_id IS NULL OR json_extract(t.data,'$.role')='estimator' OR json_extract(t.data,'$.base')='estimator')
  ORDER BY o.display_name, o.id
 `).all<{id:string; name:string}>()
}

async function assignEstimator(db: D1Database, lead: Lead, input: Input) {
 if (input.estimator_id === undefined) return
 const id = text(input.estimator_id, 'Estimator', 100, true) || null
 need(id === null || (await estimators(db)).results.some(person => person.id === id), 'Choose an active estimator')
 lead.estimator_id = id
}

function updateLead(db: D1Database, lead: Lead, previous: Lead) {
 return [
  db.prepare('INSERT INTO pl_guard(ok) SELECT EXISTS(SELECT 1 FROM pl_leads WHERE id=? AND version=?)')
   .bind(previous.id, previous.version),
  db.prepare('UPDATE pl_leads SET version=?,estimator_id=?,job_id=?,data=? WHERE id=?')
   .bind(lead.version, lead.estimator_id, lead.job_id ?? null, JSON.stringify(lead), lead.id),
 ]
}

function requireCustomerLinkAccess(actor: Actor) {
 requireManager(actor)
 need(!actor.permissions || actor.permissions.matrix.company.view && actor.permissions.matrix.company.edit,
  'Customer directory access required', 403, 'forbidden')
}

async function convert(db: D1Database, actor: Actor, lead: Lead, input: Input, clock: number) {
 if (lead.job_id) return json({lead, job_id: lead.job_id})
 need(input.expected_version === lead.version, 'Lead changed. Reload before converting.', 409, 'stale_version')
 need(lead.stage === 'won', 'Mark the lead won before converting it', 409, 'lead_not_won')
 const {job, writes} = await prepareLeadJob(db, actor, lead, input)
 const next = {...lead, version: lead.version + 1, job_id: job.id}
 try {
  await insertJob(db, actor, job, clock, [...writes, ...updateLead(db, next, lead)])
 } catch (error) {
  if (error instanceof DomainError && error.code === 'conflict') {
   const current = await getLead(db, actor, lead.id)
   if (current.job_id) return json({lead:current, job_id:current.job_id})
  }
  throw error
 }
 return json({lead:next, job_id:job.id}, 201)
}

export async function leadsResponse(request: Request, db: D1Database, actor: Actor, parts: string[], body: (request: Request) => Promise<Input>) {
 if (parts[0] !== 'leads') return null
 const manager = actor.role === 'owner' || actor.role === 'admin'
 need(!actor.agent_door && (manager || actor.role === 'estimator'), 'Lead access required', 403, 'forbidden')

 const [, id, action] = parts
 const method = request.method
 need(parts.length <= 3 && (!action || action === 'convert' || action === 'matches'), 'Unknown lead route', 404, 'not_found')
 if (method === 'GET') {
  if (!id) {
   const {results} = await leadQuery(db, actor).all<{data:string}>()
   const permissions = actor.permissions?.matrix
   return json({
    leads: results.map(row => JSON.parse(row.data) as Lead),
    estimators: manager ? (await estimators(db)).results : [],
    can_create: manager && (!permissions || permissions.leads.create),
    can_edit: !permissions || permissions.leads.edit,
    can_convert: manager && (!permissions || permissions.leads.approve && permissions.company.view && permissions.company.edit),
   })
  }
  if (action === 'matches') {
   requireCustomerLinkAccess(actor)
   const lead = await getLead(db, actor, id)
   return json({matches: await contactMatches(db, lead.contact_email)})
  }
  need(!action, 'Method not allowed', 405, 'method_not_allowed')
  return json({lead: await getLead(db, actor, id)})
 }
 const input = await body(request)
 const clock = await readClock(db)
 if (!id && method === 'POST') {
  requireManager(actor)
  const lead = planLead(createLead(input, actor), input, manager)
  await assignEstimator(db, lead, input)
  const write = db.prepare('INSERT INTO pl_leads(id,version,estimator_id,data) VALUES(?,?,?,?)')
   .bind(lead.id, lead.version, lead.estimator_id, JSON.stringify(lead))
  await transaction(db, actor, null, [write], clock, {detail:{lead_id:lead.id}})
  return json({lead}, 201)
 }
 if (id && action === 'convert' && method === 'POST') {
  requireCustomerLinkAccess(actor)
  return convert(db, actor, await getLead(db, actor, id), input, clock)
 }
 need(id && !action && method === 'PUT', 'Method not allowed', 405, 'method_not_allowed')
 const previous = await getLead(db, actor, id)
 need(input.expected_version === previous.version, 'Lead changed. Reload before saving.', 409, 'stale_version')
 need(!previous.job_id, 'This lead has already been converted', 409, 'lead_converted')
 const lead = planLead({...previous, version:previous.version + 1}, input, manager)
 await assignEstimator(db, lead, input)
 await transaction(db, actor, null, updateLead(db, lead, previous), clock, {detail:{lead_id:lead.id}})
 return json({lead})
}
