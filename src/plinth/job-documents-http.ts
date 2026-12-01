import type { Bindings } from '../auth.server'
import { assignedJob, requireJobManager } from './auth'
import { decisionDownload } from './decision-files'
import { allSubcontractors, changeDocuments, clientRecipient, documentView } from './job-documents'
import { clientAccess } from './job-customers'
import { find, need, type Actor, type Input, type Job } from './model'
import { portalEnabled } from './portal-policy'
import { jobs, readClock, readJob, saveJob } from './store'
import { awardedCompanyScopes } from './subcontractor-access'

const json = (value: unknown) => Response.json(value, {headers: {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}})

async function documentAudience(db: D1Database, job: Job, actor: Actor): Promise<Set<string> | undefined> {
 if (!assignedJob(actor, job)) return
 if (actor.role !== 'member') return new Set()
 if (await clientAccess(db, job, actor.email)) {
  if (portalEnabled(job, 'client', 'documents')) return new Set([clientRecipient])
  return
 }
 if (!portalEnabled(job, 'subcontractor', 'documents')) return
 const scopes = await awardedCompanyScopes(db, job, actor.email)
 if (scopes.length) return new Set([allSubcontractors, ...scopes.map(({vendor}) => vendor.id)])
}

export async function jobDocumentsResponse(request: Request, env: Bindings, actor: Actor, parts: string[], body: (request: Request) => Promise<Input>) {
 const inbox = parts[0] === 'document-inbox'
 if (!inbox && (parts[0] !== 'jobs' || parts[2] !== 'documents')) return null
 const db = env.DB
 if (inbox) {
  need(actor.role === 'member', 'Use the job Documents tab', 403, 'forbidden')
  need(request.method === 'GET' && parts.length === 1, 'Document route not found', 404, 'not_found')
  const sharedJobs = []
  for (const job of await jobs(db)) {
   if (!job.job_documents) continue
   const audience = await documentAudience(db, job, actor)
   if (!audience) continue
   const view = documentView(job, actor, audience)
   if (view.folders.length || view.files.length) sharedJobs.push({id: job.id, name: job.name})
  }
  return json({jobs: sharedJobs})
 }
 if (actor.role !== 'member' || request.method !== 'GET') requireJobManager(actor)
 need(!actor.permissions || actor.permissions.matrix.documents.view, 'Document access required', 403, 'forbidden')
 const clock = request.method === 'POST' ? await readClock(db) : undefined
 const job = await readJob(db, parts[1]), audience = await documentAudience(db, job, actor)
 need(audience, 'Document job not found', 404, 'not_found')
 const tail = parts.slice(3)
 if (request.method === 'GET' && tail.length === 4 && tail[0] === 'files' && tail[2] === 'versions') {
  const file = find(documentView(job, actor, audience).files, tail[1])
  return decisionDownload(db, job, file.versions.map(version => version.original), tail[3])
 }
 if (request.method === 'GET' && !tail.length) {
  const query = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase()
  need(query.length <= 200, 'Search up to 200 characters')
  return json({documents: documentView(job, actor, audience, query)})
 }
 need(request.method === 'POST', 'Document route not found', 404, 'not_found')
 const input = await body(request)
 need(input.expected_version === job.version, 'Job changed. Reload before updating documents.', 409, 'stale_version')
 const next = structuredClone(job)
 const result = await changeDocuments(db, next, actor, input, tail)
 await saveJob(db, actor, job, next, result.writes, clock)
 return json({record: {id: result.id}, documents: documentView(next, actor, audience)})
}
