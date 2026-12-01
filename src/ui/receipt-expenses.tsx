import './receipt-expenses.css'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReceiptView } from '../plinth/cost-receipts'
import type { ReportFieldDefinition } from '../plinth/report-field-model'
import { recognizeReceiptPhoto, untilStopped } from './attachment-text'
import { suggestReceipt, type ReceiptSuggestions } from './receipt-ocr'
import type { JobProps } from './job'
import { CustomValueFields, fieldFormValue } from './report-values'
import { api, cents, Field, Form, money, ReadState } from './shared'

const fields = [
 { key: 'vendor', label: 'Vendor', type: 'text' },
 { key: 'date', label: 'Receipt date', type: 'date' },
 { key: 'total', label: 'Total including tax (USD)', type: 'text', inputMode: 'decimal' },
 { key: 'tax', label: 'Tax included in total (USD)', type: 'text', inputMode: 'decimal' },
] as const
const empty = { vendor: '', date: '', total: '', tax: '' }
const fieldPrefix = 'custom:'
const reviewedFields = (fields: ReportFieldDefinition[], form: FormData) => fields.length
 ? { custom_fields: Object.fromEntries(fields.map(field => [field.id, fieldFormValue(field, form.get(fieldPrefix + field.id))])) }
 : {}

function Capture({ codes, customFields, save }: { codes: string[]; customFields: ReportFieldDefinition[]; save: (form: FormData) => Promise<void> }) {
 const [photo, setPhoto] = useState<File>(), [preview, setPreview] = useState('')
 const [values, setValues] = useState(empty), [suggestions, setSuggestions] = useState<ReceiptSuggestions>({})
 const [status, setStatus] = useState(''), [busy, setBusy] = useState(false), [extracted, setExtracted] = useState('')
 const [confirmed, setConfirmed] = useState(false), [code, setCode] = useState('')
 const codeLabel = useId()
 const scan = useRef<AbortController | null>(null)
 const camera = useRef<HTMLInputElement>(null), picker = useRef<HTMLInputElement>(null)
 useEffect(() => {
  if (!photo) return
  const url = URL.createObjectURL(photo)
  setPreview(url)
  return () => { URL.revokeObjectURL(url); scan.current?.abort() }
 }, [photo])
 async function readPhoto() {
  if (!photo || scan.current) return
  const controller = new AbortController(), cleanup: (() => void)[] = []
  scan.current = controller
  setBusy(true); setConfirmed(false); setStatus('Reading photo in this browser…')
  const release = () => cleanup.splice(0).reverse().forEach(dispose => dispose())
  controller.signal.addEventListener('abort', release, { once: true })
  const timer = window.setTimeout(() => controller.abort(), 120_000)
  try {
   const result = await untilStopped(recognizeReceiptPhoto(photo, { signal: controller.signal, cleanup, progress: setStatus }), controller.signal)
   const next = suggestReceipt(result.lines)
   setExtracted(result.text); setSuggestions(next)
   setValues(current => {
    const updated = { ...current }
    for (const { key } of fields) if (next[key]) updated[key] = next[key].value
    return updated
   })
   setStatus(result.text ? 'Check the suggested fields against the photo and fill in any gaps.' : 'No text was recognized. Enter the details from the photo.')
  } catch {
   setStatus(controller.signal.aborted ? 'Photo reading stopped. Enter the details from the photo.' : 'This photo could not be read by OCR. Enter the details from the photo.')
  } finally {
   window.clearTimeout(timer); release(); scan.current = null; setBusy(false)
  }
 }
 function selectPhoto(file: File | undefined, other: HTMLInputElement | null) {
  if (!file) return
  if (other) other.value = ''
  setPhoto(file); setPreview(''); setValues(empty); setSuggestions({}); setExtracted(''); setConfirmed(false); setCode('')
  setStatus(file.size > 10 * 1024 * 1024 ? 'Choose a receipt photo up to 10 MB.' : '')
 }
 return <section className="card narrow receipt-capture">
  <h2>Photograph a receipt</h2>
  <p>Take a photo or choose a JPEG, PNG or WebP up to 10 MB. English OCR runs on this device.</p>
  <Form submit="Submit expense draft" reset={false} action={async form => {
   if (busy) throw new Error('Finish or stop reading the photo before submitting.')
   if (!photo?.size || photo.size > 10 * 1024 * 1024) throw new Error('Choose a receipt photo up to 10 MB.')
   form.set('photo', photo)
   await save(form)
  }}>
   <label>Take receipt photo<input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy}
    onChange={event => selectPhoto(event.target.files?.[0], picker.current)}/></label>
   <label>Choose saved receipt photo<input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
    onChange={event => selectPhoto(event.target.files?.[0], camera.current)}/></label>
   {preview && <img src={preview} alt="Selected receipt"/>}
   <div className="button-row">
    <button type="button" className="secondary" disabled={!photo || photo.size > 10 * 1024 * 1024 || busy} onClick={() => void readPhoto()}>Read receipt photo</button>
    {busy && <button type="button" className="secondary" onClick={() => scan.current?.abort()}>Stop reading</button>}
   </div>
   {status && <p role="status">{status}</p>}
   {extracted && <details><summary>Recognized text</summary><label>Unverified OCR text<textarea value={extracted} readOnly rows={6}/></label></details>}
   <div className="fields">
    {fields.map(({ key, label, ...options }) => <div key={key}>
     <Field {...options} name={key} label={label} value={values[key]} disabled={busy} maxLength={200}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
       setValues(current => ({ ...current, [key]: event.target.value })); setConfirmed(false)
      }}/>
     {suggestions[key] && suggestions[key].value === values[key] && <small>Suggested from OCR · {suggestions[key].confidence}% line confidence</small>}
    </div>)}
    <label><span id={codeLabel}>Cost code</span><select aria-labelledby={codeLabel} name="cost_code" required value={code} onChange={event => {
     setCode(event.target.value); setConfirmed(false)
    }}>
     <option value="">Choose a job cost code</option>
     {codes.map(code => <option key={code}>{code}</option>)}
    </select></label>
   </div>
   <p>Enter zero tax if the receipt shows none. The total includes tax.</p>
   {customFields.length > 0 && <CustomValueFields key={preview} fields={customFields} values={{}} namePrefix={fieldPrefix}/>}
   <label className="check"><input name="confirm" type="checkbox" required checked={confirmed} disabled={busy}
    onChange={event => setConfirmed(event.target.checked)}/>I reviewed the receipt, total, tax and cost code.</label>
  </Form>
 </section>
}

type Inbox = { receipts: ReceiptView[]; codes: string[]; can_create: boolean; fields?: ReportFieldDefinition[]; requires_office_submission?: boolean }
export function ReceiptExpenses({ job, mutate, refresh }: JobProps) {
 const [inbox, setInbox] = useState<Inbox>(), [loading, setLoading] = useState(true), [error, setError] = useState('')
 const [notice, setNotice] = useState('')
 const root = '/jobs/' + job.id + '/costs/receipts'
 const load = async () => {
  setLoading(true)
  try { setInbox(await api(root)); setError('') }
  catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load receipt expenses.') }
  finally { setLoading(false) }
 }
 useEffect(() => { void load() }, [root, job.version])
 const customFields = inbox?.fields ?? []
 const save = async (form: FormData) => {
  setNotice('')
  const payload = new FormData()
  payload.set('photo', form.get('photo')!)
  payload.set('review', JSON.stringify({
   expected_version: job.version, vendor: form.get('vendor'), dated_on: form.get('date'), cost_code: form.get('cost_code'),
   amount_cents: cents(form.get('total'), 'total'), tax_cents: cents(form.get('tax'), 'tax'), confirm: form.get('confirm') === 'on',
   ...reviewedFields(customFields, form),
  }))
  try {
   const result = await api(root, payload)
   setNotice(result.reused ? 'This exact photo is already on file. The existing expense is shown below.' : 'Expense draft submitted for approval.')
  } catch (error) {
   await load()
   throw error
  } finally {
   await refresh().catch(() => {})
  }
 }
 return <div className="stack">
  {(!inbox || error) && <ReadState label="Receipt expenses" loading={loading} error={error} retry={load}/>}
  {inbox?.can_create && (inbox.requires_office_submission
   ? <p className="notice">Ask the office to submit this receipt with the required financial fields.</p>
   : inbox.codes.length ? <Capture codes={inbox.codes} customFields={customFields} save={save}/>
    : <p className="notice">This job needs an accepted budget cost code before you can submit a receipt.</p>)}
  {notice && <p role="status">{notice}</p>}
  {inbox && <section className="card">
   <h2>Receipt expenses</h2>
   {!inbox.receipts.length && <p>No receipt expenses yet.</p>}
   {inbox.receipts.map(row => <article className="record" key={row.id}>
    <h3>{row.receipt.vendor}</h3>
    <p>{row.dated_on} · {row.cost_code} · {money(row.amount_cents)} total · {money(row.receipt.tax_cents)} tax</p>
    <p>Submitted by {row.prepared_by.name} · {row.approved_by ? `Posted in ${row.posted_period} by ${row.approved_by.name}` : 'Awaiting office approval'}</p>
    <a href={'/api/plinth' + root + '/' + row.id + '/original'}>Download original receipt photo</a>
    {row.can_approve && <Form submit="Approve and post expense" action={async form => {
     const month = form.get('posting_period')
     try {
      await mutate('/costs/receipts/' + row.id + '/approve', { ...(month ? { posting_period: month } : {}), ...reviewedFields(customFields, form) })
     } catch (error) {
      await load()
      throw error
     }
    }}>
     <Field name="posting_period" label={`Posting month (defaults to ${row.period})`} type="month" required={false}/>
     {customFields.length > 0 && <CustomValueFields fields={customFields} values={row.custom_fields ?? {}} namePrefix={fieldPrefix}/>}
    </Form>}
   </article>)}
  </section>}
 </div>
}
