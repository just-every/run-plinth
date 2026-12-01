import { operatorAuth, type Bindings } from '../auth.server'
import { auditSql } from './audit'
import { requireOwner } from './auth'
import { cents, DomainError, need, object, stamp, text, type Actor, type Input, type Stamp, type TeamRole } from './model'
import { readClock, transaction } from './store'
import { presets as presetRoles } from './role-model'
import { roleOf } from './role-store'

/** A project manager is an operator-auth administrator narrowed to assigned jobs and an owner-set PO approval limit (USD cents, inclusive).
 * ROLE-002: an estimator, superintendent or crew member is the same narrowing with a different preset; their PO limit is always zero. */
export interface TeamGrant { /** Unique for every saved assignment, even when an administrator transition resets its version. */ assignment_id?: string; role: TeamRole | 'custom'; /** ROLE-006: a custom role names the operator-auth role it rides on and its definition. */ base?: TeamRole | 'admin'; role_id?: string; job_ids: string[]; po_limit_cents: number; updated_by: Stamp }
const presets: TeamRole[] = ['project_manager', 'estimator', 'superintendent', 'crew', 'bookkeeper', 'reader']
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
const upsertAssignment = 'INSERT INTO pl_team(operator_id,version,data) VALUES(?,1,?) ON CONFLICT(operator_id) DO UPDATE SET version=pl_team.version+1,data=excluded.data'
const assignmentAudit = "INSERT INTO oa_auth_audit(id,actor_id,action,value,created_at) VALUES(?,?,'plinth.role',?,?)"

async function readAssignment(db: D1Database, actor: Actor, input: Input) {
 need(input.role === 'custom' || presets.includes(input.role as TeamRole), 'Choose a preset or custom role')
 const custom = input.role === 'custom' ? await roleOf(db, text(input.role_id, 'role_id', 100)) : null
 need(input.role !== 'custom' || custom, 'Choose an existing custom role', 404, 'not_found')
 const base = custom ? presetRoles[custom.role.copy_of].base : undefined
 need(base === 'admin' || Array.isArray(input.job_ids) && input.job_ids.length <= 500, 'job_ids must be a list of up to 500')
 const job_ids = base === 'admin' ? [] : [...new Set((input.job_ids as unknown[]).map(j => text(j, 'job id', 100)))]
 const jobCount = 'SELECT count(*) AS n FROM pl_jobs WHERE id IN (SELECT value FROM json_each(?))'
 const jobList = JSON.stringify(job_ids)
 const known = (await db.prepare(jobCount).bind(jobList).first<{ n: number }>())!.n
 need(known === job_ids.length, 'Assign existing jobs only', 404, 'not_found')
 const role = input.role as TeamRole | 'custom'
 const grant: TeamGrant = { assignment_id: crypto.randomUUID(), role, ...(custom ? { base, role_id: custom.role.id } : {}), job_ids, po_limit_cents: role === 'project_manager' ? cents(input.po_limit_cents, 'po_limit_cents') : 0, updated_by: stamp(actor) }
 const auditRole = custom ? 'custom:' + custom.role.id : role
 return { grant, auditRole, custom, jobCount, jobList }
}

/** Base commits the invitation and this scoped assignment together before sending the link. */
async function inviteScoped(request: Request, env: Bindings, actor: Actor, input: Input) {
 const { grant, auditRole, custom, jobCount, jobList } = await readAssignment(env.DB, actor, input)
 need(grant.base !== 'admin', 'Use a role copied from an assigned-job preset', 400, 'unscoped_invite')
 const auth = operatorAuth(env, { audit(event) {
  need(event.action === 'operators.invite' && event.actorId === actor.id && event.subjectId, 'Invitation authority changed', 409, 'conflict')
  const roleFence = custom ? ' AND EXISTS(SELECT 1 FROM pl_roles WHERE id=? AND version=?)' : ''
  const audit = auditSql(actor, { subject_id: event.subjectId, detail: { role: auditRole, job_ids: grant.job_ids } })
  return [
   [`SELECT CASE WHEN (${jobCount})=?${roleFence} THEN 1 ELSE json_extract('[]', '$[plinth_assignment_changed') END`, [jobList, grant.job_ids.length, ...(custom ? [custom.role.id, custom.version] : [])]],
   [upsertAssignment, [event.subjectId, JSON.stringify(grant)]],
   [assignmentAudit, [crypto.randomUUID(), actor.id, `${event.subjectId}:${auditRole}:invited`, event.now]],
   [audit.sql, audit.params],
   ['UPDATE pl_clock SET version=version+1 WHERE id=1', []],
  ]
 } })
 try {
  return Response.json(await auth.invite(request, { email: text(input.email, 'email', 254), displayName: text(input.displayName, 'name', 100), role: 'admin', returnTo: '/app' }), { status: 202, headers })
 } catch (error) {
  if (String(error).includes('plinth_assignment_changed')) throw new DomainError('conflict', 'The selected jobs or role changed. Reload before inviting.', 409)
  throw error
 }
}
/** Read on every request, so a role or assignment change applies on that person's next request. */
export async function teamGrant(db: D1Database, operatorId: string): Promise<{ version: number; grant: TeamGrant } | null> {
 const row = await db.prepare('SELECT version,data FROM pl_team WHERE operator_id=?').bind(operatorId).first<{ version: number; data: string }>()
 return row ? { version: row.version, grant: JSON.parse(row.data) as TeamGrant } : null
}
/** List internal people and their roles. Only the owner can invite staff or change assignments. */
export async function teamResponse(request: Request, env: Bindings, actor: Actor, parts: string[], readBody: (request: Request) => Promise<Input>): Promise<Response | null> {
 if (parts[0] !== 'team') return null
 const db = env.DB
 need(actor.role === 'owner' || actor.role === 'admin', 'Only an owner or administrator reads the team', 403, 'forbidden')
 if (request.method === 'POST' && parts.length === 2 && parts[1] === 'invite') {
  requireOwner(actor)
  return inviteScoped(request, env, actor, await readBody(request))
 }
 if (request.method === 'GET' && parts.length === 1) {
  const { results } = await db.prepare("SELECT o.id,o.email,o.display_name,o.role,o.status,t.version,t.data FROM oa_operators o LEFT JOIN pl_team t ON t.operator_id=o.id WHERE (o.status='active' OR (? AND o.status='invited' AND t.operator_id IS NOT NULL)) AND o.role IN ('owner','admin') ORDER BY o.email").bind(actor.role === 'owner' ? 1 : 0).all<{ id: string; email: string; display_name: string; role: string; status: string; version: number | null; data: string | null }>()
  const names = new Map((await db.prepare('SELECT id,json_extract(data,\'$.name\') AS name FROM pl_roles').all<{ id: string; name: string }>()).results.map(r => [r.id, r.name]))
  return Response.json({ team: results.map(r => {
   const grant = r.data ? JSON.parse(r.data) as TeamGrant : null
   return { id: r.id, email: r.email, name: r.display_name, status: r.status, role: grant?.role ?? r.role, ...(grant ? { version: r.version, ...grant, role_name: grant.role_id ? names.get(grant.role_id) : undefined } : {}) }
  }) }, { headers })
 }
 need(request.method === 'PUT' && parts.length === 2, 'Unknown team route', 404, 'not_found'); requireOwner(actor)
 const input = object(await readBody(request)), clock = await readClock(db), id = text(parts[1], 'operator id', 100)
 const person = await db.prepare("SELECT role FROM oa_operators WHERE id=? AND status='active'").bind(id).first<{ role: string }>()
 need(person?.role === 'admin', 'Invite the person as an administrator under People & access first', 409, 'not_admin')
 const previous = await teamGrant(db, id)
 need(input.expected_version === (previous?.version ?? 0), 'Their role changed; reload before saving', 409, 'stale_version')
 const audit = (value: string) => db.prepare(assignmentAudit).bind(crypto.randomUUID(), actor.id, value, Date.now())
 const stale = previous ? db.prepare('INSERT INTO pl_guard(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pl_team WHERE operator_id=? AND version=?) THEN 1 ELSE 0 END').bind(id, previous.version) : db.prepare('INSERT INTO pl_guard(ok) SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM pl_team WHERE operator_id=?) THEN 1 ELSE 0 END').bind(id)
 if (input.role === 'admin') {
  await transaction(db, actor, null, [stale, db.prepare('DELETE FROM pl_team WHERE operator_id=?').bind(id), audit(`${id}:admin`)], clock)
  return Response.json({ member: { id, role: 'admin' } }, { headers })
 }
 const { grant, auditRole, custom } = await readAssignment(db, actor, input)
 const version = (previous?.version ?? 0) + 1
 await transaction(db, actor, null, [stale, db.prepare(upsertAssignment).bind(id, JSON.stringify(grant)), audit(`${id}:${auditRole}:${version}`), ...(custom ? [db.prepare('INSERT INTO pl_guard(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pl_roles WHERE id=? AND version=?) THEN 1 ELSE 0 END').bind(custom.role.id, custom.version)] : [])], clock)
 return Response.json({ member: { id, version, ...grant } }, { headers })
}
