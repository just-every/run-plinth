import { canonicalJson, sha256, type Diagnostic, type MappingResult, type SourceBundle, type SourceRecord } from '../modules/import-kit/src/d1/index.ts'
import { IMPORT_NAMESPACE } from './import-source.ts'
import { DomainError, need, text, type Actor, type Job, type Stamp } from './model.ts'
import type { Workbook } from './workbook-import.ts'

export const BUILDERTREND_FORMAT = 'buildertrend-jobs-v1'
export const BUILDERTREND_KIND = 'buildertrend-job'
const headers = {
  name: 'Job Name',
  street: 'Street Address',
  city: 'City',
  state: 'State',
  zip: 'Zip Code',
  client: 'Clients',
  email: 'Client Email',
  status: 'Job Status',
  type: 'Job Type',
  contract: 'Contract Type',
  projected_start: 'Projected Start',
  actual_start: 'Actual Start',
  projected_completion: 'Projected Completion',
  actual_completion: 'Actual Completion',
}
const dates = ['projected_start', 'actual_start', 'projected_completion', 'actual_completion'] as const

interface BuildertrendJob {
  name: string
  address: string
  client_name: string
  client_email: string
  source_details: Partial<Record<typeof dates[number] | 'status' | 'type' | 'contract', string>>
  source_coordinates: { row: number; columns: { field: string; column: number; line: number; character: number }[] }
}

function date(value: string, label: string, date1904: boolean) {
  if (!value) return ''
  // XLSX dates can be stored as either an Excel day number or US display text.
  if (/^\d+(?:\.0+)?$/.test(value)) {
    const serial = Number(value)
    need(serial <= 2_957_003 && (date1904 || serial > 0 && serial !== 60), `${label} has an invalid Excel day number`)
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30)
    return new Date(epoch + serial * 86_400_000).toISOString().slice(0, 10)
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  const iso = us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : value
  need(/^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso, `${label} must be a real date (M/D/YYYY or an Excel date)`)
  return iso
}

export function buildertrendSource(book: Workbook) {
  const normalize = (label: string) => label.trim().toLowerCase()
  const sheets = book.sheets.filter(s => s.rows[0].cells.some(c => normalize(c.value) === 'job name'))
  need(sheets.length === 1, 'Expected one Jobs List worksheet with a Job Name column in row 1')
  const sheet = sheets[0]
  const header = sheet.rows[0].cells.map(cell => normalize(cell.value))
  const columns = new Map<keyof typeof headers, number>()
  for (const key of Object.keys(headers) as (keyof typeof headers)[]) {
    const label = normalize(headers[key])
    const matches = header.flatMap((value, index) => value === label || (key === 'status' && value === 'status') || (key === 'type' && value === 'type') || (dates.some(d => d === key) && value === label + ' date') ? [index] : [])
    need(matches.length <= 1, `The workbook contains multiple ${headers[key]} columns`)
    if (matches.length) columns.set(key, matches[0])
  }
  const diagnostics: Diagnostic[] = book.problems.map(message => ({ severity: 'error', code: 'unsupported_workbook', message }))
  const records: SourceRecord[] = []
  const rows: BuildertrendJob[] = []
  const seen = new Map<string, { row: number; content: string }>()
  for (const row of sheet.rows.slice(1)) {
    if (!row.cells.some(cell => cell.value.trim() || cell.formula || cell.problem)) continue
    const location = { artifact: book.name, row: row.number, pointer: sheet.name }
    const read = (key: keyof typeof headers) => {
      const column = columns.get(key)
      const cell = column === undefined ? undefined : row.cells[column]
      need(!cell?.problem && cell?.formula === undefined, `${headers[key]} at ${cell?.address} must contain a literal value`)
      return cell?.value.trim() ?? ''
    }
    try {
      const name = text(read('name'), 'Job Name', 200)
      const sourceId = sha256(name.normalize('NFC').toLowerCase())
      const client_email = text(read('email'), 'Client Email', 254, true).toLowerCase()
      need(!client_email || /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(client_email), 'Client Email must contain one email address or be blank')
      const city = read('city'), state = read('state'), rawZip = read('zip')
      const zip = /^\d{1,4}$/.test(rawZip) ? rawZip.padStart(5, '0') : rawZip
      const address = text([read('street'), city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), 'Site address', 500, true)
      const client_name = text(read('client'), 'Clients', 200, true)
      const source_details: BuildertrendJob['source_details'] = {}
      for (const key of ['status', 'type', 'contract'] as const) {
        const value = text(read(key), headers[key], 200, true)
        if (value) source_details[key] = value
      }
      for (const key of dates) {
        const value = date(read(key), headers[key], book.date1904 ?? false)
        if (value) source_details[key] = value
      }
      const content = canonicalJson(row.cells.map(cell => cell.value))
      const previous = seen.get(sourceId)
      if (previous) {
        const identical = previous.content === content
        diagnostics.push({ severity: identical ? 'warning' : 'error', code: identical ? 'duplicate_row' : 'duplicate_job_name', message: identical ? `Identical to row ${previous.row}; imports once` : `Job Name is also used on row ${previous.row}. Give the jobs distinct names in Buildertrend and export again.`, kind: BUILDERTREND_KIND, sourceId, location })
        continue
      }
      seen.set(sourceId, { row: row.number, content })
      const source_coordinates = {
        row: row.number,
        columns: [...columns.values()].sort((a, b) => a - b).map(index => ({ field: sheet.rows[0].cells[index].value, column: index + 1, line: row.number, character: 1 })),
      }
      const payload = { name, address, client_name, client_email, source_details, source_coordinates }
      rows.push(payload)
      records.push({ namespace: IMPORT_NAMESPACE, kind: BUILDERTREND_KIND, sourceId, payload, payloadHash: sha256(canonicalJson(payload)), artifactHash: book.hash, location })
    } catch (error) {
      if (!(error instanceof DomainError)) throw error
      diagnostics.push({ severity: 'error', code: 'invalid_row', message: error.message, location })
    }
  }
  if (!rows.length) diagnostics.push({ severity: 'error', code: 'empty_export', message: 'The worksheet has no importable jobs' })
  const source: SourceBundle = {
    records, diagnostics,
    artifacts: [{ name: book.name, sha256: book.hash, size: book.size, original: { status: 'available', base64: book.base64 } }],
  }
  return { source, rows, diagnostics, canAdopt: diagnostics.every(d => d.severity === 'warning') }
}

export function buildertrendEffect(record: SourceRecord, actor: Actor): MappingResult {
  const row = record.payload as unknown as BuildertrendJob
  const id = `import-${sha256(`${BUILDERTREND_KIND}:${record.sourceId}`).slice(0, 32)}`
  const source: Stamp = { id: `source:${record.artifactHash}`, name: 'Buildertrend Jobs List', role: 'agent', at: 'source-undated' }
  const job: Job = {
    id, version: 1, name: row.name, address: row.address, client_email: row.client_email,
    ...(row.client_name ? { client_name: row.client_name } : {}),
    status: 'quoting', created_by: source, quotes: [], schedules: [], diary: [], variations: [], orders: [], claims: [], approvals: [],
    import_evidence: {
      format: BUILDERTREND_FORMAT, artifact_sha256: record.artifactHash, source_name: record.location.artifact,
      source_details: row.source_details, acceptance_verified: false, reviewed_by: { id: actor.id, name: actor.name, role: actor.role },
    },
  }
  return { effects: [{ targetKind: 'construction-project', targetId: id, value: { data: canonicalJson(job), version: 1, attachments: [] } }] }
}
