import { digest, photoMime } from './attachments'
import { auditStatement } from './audit'
import { costFields } from './cost-fields'
import { prepareCostSource, sourceAction } from './cost-labor'
import { refreshExceptions } from './cost-exceptions'
import { costs, type CostSource, type ExpenseReceipt } from './cost-model'
import { active, cents, DomainError, need, object, text, usdOnly, type Actor, type Input, type Job } from './model'
import { fieldConfig } from './report-store'
import { jobOf, readClock, saveJob } from './store'

const maxPhotoBytes = 10 * 1024 * 1024
const chunkBytes = 512 * 1024
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }
const json = (value: unknown) => Response.json(value, { headers })
const office = (actor: Actor) => actor.role === 'owner' || actor.role === 'admin' && (!actor.permissions || actor.permissions.financial)
const canEdit = (actor: Actor, action: 'create' | 'approve') => !actor.permissions || actor.permissions.matrix.time[action]
const visible = (row: CostSource, actor: Actor) => row.receipt && (office(actor) || row.prepared_by.id === actor.id)

function receiptView(job: Job, row: CostSource, actor: Actor) {
 const { id, dated_on, period, cost_code, amount_cents, prepared_by, approved_by, posted_period, receipt } = row
 const separate = job.cost_records?.policy?.separate_approval ?? true
 return { id, dated_on, period, cost_code, amount_cents, prepared_by, approved_by, posted_period, receipt: receipt!,
  ...(office(actor) ? { custom_fields: job.cost_records?.record_fields?.[id]?.values ?? {} } : {}),
  can_approve: job.status === 'active' && !approved_by && office(actor) && canEdit(actor, 'approve') && (!separate || prepared_by.id !== actor.id) }
}
export type ReceiptView = ReturnType<typeof receiptView>

async function readUpload(request: Request) {
 const type = request.headers.get('content-type') ?? ''
 need(/^multipart\/form-data\s*;/i.test(type), 'Send the receipt as multipart form data', 415, 'content_type')
 need(request.body, 'A receipt photo is required')
 const limit = maxPhotoBytes + 32 * 1024
 let size = 0
 const stream = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
  transform(chunk, controller) {
   size += chunk.byteLength
   need(size <= limit, 'Receipt upload exceeds 10 MB', 413, 'body_size')
   controller.enqueue(chunk)
  },
 }))
 let form: FormData, input: Input
 try {
  form = await new Response(stream, { headers: { 'content-type': type } }).formData()
  const fields = form.get('review')
  need(typeof fields === 'string', 'Reviewed receipt fields are required')
  input = object(JSON.parse(fields))
 } catch (error) {
  if (error instanceof DomainError) throw error
  throw new DomainError('receipt_upload', 'Could not read the photo and reviewed receipt fields')
 }
 const file = form.get('photo')
 need(file instanceof File && file.size > 0, 'Choose a receipt photo')
 need(file.size <= maxPhotoBytes, 'Receipt photo exceeds 10 MB', 413, 'body_size')
 const name = text(file.name, 'Receipt filename', 200)
 need(!/[\x00-\x1f/\\]/.test(name), 'Invalid receipt filename')
 const bytes = new Uint8Array(await file.arrayBuffer()), mime = photoMime(bytes)
 need(mime !== 'image/gif' && (file.type === mime || file.type === 'application/octet-stream'), 'Choose a JPEG, PNG or WebP receipt photo matching its file type')
 return { input, bytes, photo: { name, mime, size: bytes.length, checksum: await digest(bytes) } }
}

/** Store chunks in the job's existing archive and erasure custody, alongside the draft in one batch. */
function photoWrites(db: D1Database, jobId: string, id: string, bytes: Uint8Array, photo: ExpenseReceipt) {
 const writes: D1PreparedStatement[] = []
 for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
  const chunk = bytes.slice(offset, offset + chunkBytes)
  const part = id + ':' + String(offset / chunkBytes).padStart(2, '0')
  writes.push(db.prepare('INSERT INTO pl_attachments(id,job_id,entry_id,name,mime,checksum,size,bytes) VALUES(?,?,?,?,?,?,?,?)')
   .bind(part, jobId, id, photo.name, photo.mime, photo.checksum, chunk.length, chunk.buffer))
 }
 return writes
}

export async function receiptDownload(db: D1Database, job: Job, actor: Actor, row: CostSource) {
 const photo = row.receipt!
 const { results } = await db.prepare('SELECT bytes FROM pl_attachments WHERE job_id=? AND entry_id=? ORDER BY id')
  .bind(job.id, row.id).all<{ bytes: ArrayBuffer }>()
 const bytes = new Uint8Array(photo.size)
 let offset = 0
 for (const part of results) {
  const chunk = new Uint8Array(part.bytes)
  need(offset + chunk.length <= photo.size, 'Receipt integrity check failed', 503, 'document_integrity')
  bytes.set(chunk, offset)
  offset += chunk.length
 }
 need(offset === photo.size && await digest(bytes) === photo.checksum, 'Receipt integrity check failed', 503, 'document_integrity')
 await db.batch([auditStatement(db, actor, { kind: 'export', action: 'cost.source.original', job_id: job.id,
  subject_kind: 'cost_source', subject_id: row.id, detail: { checksum: photo.checksum } })])
 return new Response(bytes, { headers: { ...headers, 'content-type': photo.mime, 'content-length': String(photo.size),
  'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(photo.name),
  'content-security-policy': "default-src 'none'; sandbox", 'x-content-sha256': photo.checksum } })
}

export async function receiptResponse(db: D1Database, actor: Actor, jobId: string, request: Request, readJson: () => Promise<Input>, id?: string, action?: string) {
 need(office(actor) || ['admin', 'project_manager', 'crew', 'superintendent'].includes(actor.role), 'Receipt capture is available to authorized company staff', 403, 'forbidden')
 const clock = await readClock(db), previous = await jobOf(db, actor, jobId)
 usdOnly(previous)
 const rows = previous.cost_records?.sources ?? []
 if (request.method === 'GET') {
  if (!id) {
   const fields = (await fieldConfig(db)).fields.filter(field => field.record_scope === 'financial')
   return json({ receipts: rows.filter(row => visible(row, actor)).map(row => receiptView(previous, row, actor)),
    codes: previous.budgets?.at(-1)?.codes.map(code => code.cost_code) ?? [], can_create: previous.status === 'active' && canEdit(actor, 'create'),
    ...(office(actor) ? { fields } : { requires_office_submission: fields.some(field => field.required_at_stages.includes('draft')) }) })
  }
  need(action === 'original', 'Unknown receipt route', 404, 'not_found')
  const row = rows.find(row => row.id === id && visible(row, actor))
  need(row, 'Receipt not found', 404, 'not_found')
  return receiptDownload(db, previous, actor, row)
 }
 need(request.method === 'POST', 'Method not allowed', 405, 'method_not_allowed')
 if (id) {
  need(action === 'approve', 'Unknown receipt action', 404, 'not_found')
  need(office(actor) && canEdit(actor, 'approve'), 'Only an authorized office approver can post a receipt expense', 403, 'forbidden')
  active(previous)
  const input = await readJson()
  need(input.expected_version === previous.version, 'Job changed; reload before approving this receipt', 409, 'stale_version')
  need(rows.some(row => row.id === id && row.receipt), 'Receipt not found', 404, 'not_found')
  const job = structuredClone(previous), row = await sourceAction(job, actor, input, id, 'approve')
  await costFields(db, job, row.id, input, 'approved')
  refreshExceptions(job)
  await saveJob(db, actor, previous, job, [], clock)
  return json({ version: job.version, record: receiptView(job, row, actor) })
 }
 need(canEdit(actor, 'create'), 'Your role cannot submit receipts', 403, 'forbidden')
 const { input, photo, bytes } = await readUpload(request)
 const duplicate = rows.find(row => row.receipt?.checksum === photo.checksum)
 if (duplicate && visible(duplicate, actor)) return json({ version: previous.version, record: receiptView(previous, duplicate, actor), reused: true })
 const elsewhere = await db.prepare(`SELECT 1 FROM pl_jobs j, json_each(j.data, '$.cost_records.sources') AS s
  WHERE j.id<>? AND json_extract(s.value,'$.receipt.checksum')=? LIMIT 1`).bind(jobId, photo.checksum).first()
 need(!duplicate && !elsewhere, 'This exact receipt is already on file for this company', 409, 'cost_duplicate')
 active(previous)
 need(input.expected_version === previous.version, 'Job changed; reload before submitting this receipt', 409, 'stale_version')
 need(input.confirm === true, 'Confirm that you reviewed the receipt fields and coding')
 need(office(actor) || input.custom_fields === undefined, 'Only authorized office staff can set financial fields', 403, 'forbidden')
 const receipt = { ...photo, vendor: text(input.vendor, 'Vendor', 200), tax_cents: cents(input.tax_cents, 'tax_cents') }
 const job = structuredClone(previous)
 const row = await prepareCostSource(job, actor, {
  kind: 'expense', reference: 'receipt:' + photo.checksum, employee_reference: actor.id,
  dated_on: input.dated_on, period: String(input.dated_on).slice(0, 7), cost_code: input.cost_code, amount_cents: input.amount_cents,
 }, undefined, undefined, receipt)
 costs(job).sources.push(row)
 try { await costFields(db, job, row.id, input, 'draft') }
 catch (error) {
  if (!office(actor) && error instanceof DomainError && error.code === 'required_fields') {
   throw new DomainError('required_fields', 'Ask the office to submit this receipt with the required financial fields', 409)
  }
  throw error
 }
 refreshExceptions(job)
 // The installation clock fences the cross-job duplicate lookup as well as the same-job write.
 await saveJob(db, actor, previous, job, photoWrites(db, job.id, row.id, bytes, receipt), clock)
 return json({ version: job.version, record: receiptView(job, row, actor), reused: false })
}
