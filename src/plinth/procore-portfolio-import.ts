import { Buffer } from 'node:buffer'
import { canonicalJson, sha256, type ImportMapping, type SourceBundle } from '../modules/import-kit/src/d1/index.ts'
import { IMPORT_NAMESPACE, readJobCsv, type CsvInspection, type SourceDeclaration } from './import-source'
import { DomainError, type Actor, type Job, type Stamp } from './model'
import { PROCORE_PORTFOLIO } from './procore-portfolio-format'

const numberField = 'Project Number'
const nameField = 'Project Name'
const dateFields = ['Start Date', 'Completion Date', 'Actual Start Date', 'Projected Finish Date', 'Warranty Start Date', 'Warranty End Date'] as const
const addressFields = ['Address', 'City', 'State', 'Zip', 'Country'] as const

export const procoreTreatments: Record<string, string> = {
  [numberField]: 'Stable Procore project identity',
  [nameField]: 'Draft job name',
  ...Object.fromEntries(addressFields.map(field => [field, 'Draft job site address'])),
  Stage: 'Retained source stage; the native job remains a draft',
  ...Object.fromEntries(dateFields.map(field => [field, 'Retained source date as exported'])),
}

interface PortfolioRow {
  external_id: string
  title: string
  site_address: string
  stage: string
  dates: Partial<Record<(typeof dateFields)[number], string>>
}

export function inspectProcorePortfolio(csv: string, declaration?: SourceDeclaration): CsvInspection & { rows: PortfolioRow[] } {
  const { table, diagnostics, bytes } = readJobCsv(csv, PROCORE_PORTFOLIO.artifact)
  const header = table.shift() ?? []
  const columns = header.map(cell => cell.value.trim())
  const at = (row: number, column: number) => ({ artifact: PROCORE_PORTFOLIO.artifact, row, column, line: row, character: 1, pointer: '/columns/' + (column - 1) })
  for (const required of [numberField, nameField]) {
    if (!columns.includes(required)) diagnostics.push({ code: 'INVALID_HEADER', message: 'Include ' + required + ' in the Procore Portfolio export.', location: header[0]?.location ?? at(1, 1) })
  }
  for (const [index, field] of columns.entries()) {
    if (columns.indexOf(field) !== index) diagnostics.push({ code: 'INVALID_HEADER', message: 'Repeated CSV column: ' + field, location: header[index].location })
  }
  if (!table.length) diagnostics.push({ code: 'EMPTY_CSV', message: 'Export at least one Procore project.', location: at(2, 1) })

  const rows: PortfolioRow[] = [], seen = new Set<string>()
  const validHeader = !diagnostics.some(diagnostic => diagnostic.location.row === 1)
  for (const [index, fields] of table.entries()) {
    const row = index + 2
    const value = (field: string) => fields[columns.indexOf(field)]?.value.trim() ?? ''
    const issue = (field: string, message: string, code = 'INVALID_ROW') => {
      const column = Math.max(0, columns.indexOf(field))
      diagnostics.push({ code, message: 'Row ' + row + ': ' + message, field, location: fields[column]?.location ?? at(row, column + 1) })
    }
    const external_id = value(numberField), title = value(nameField)
    const stateZip = [value('State'), value('Zip')].filter(Boolean).join(' ')
    const site_address = [value('Address'), value('City'), stateZip, value('Country')].filter(Boolean).join(', ')
    const dates = Object.fromEntries(dateFields.map(field => [field, value(field)]).filter(([, date]) => date))
    rows.push({ external_id, title, site_address, stage: value('Stage'), dates })
    if (!validHeader) continue
    if (fields.length !== columns.length) issue(numberField, 'expected ' + columns.length + ' fields.')
    if (!external_id || external_id.length > 200 || /[\x00-\x1f\x7f]/.test(external_id)) issue(numberField, 'provide a stable Project Number of up to 200 characters in Procore.')
    else if (seen.has(external_id)) issue(numberField, 'Project Number is repeated. Assign unique numbers in Procore and export again.', 'DUPLICATE_ID')
    seen.add(external_id)
    if (!title || title.length > 200) issue(nameField, 'Project Name is required and must be at most 200 characters.')
    if (site_address.length > 500) issue('Address', 'combined site address exceeds 500 characters.')
  }
  return { artifact: PROCORE_PORTFOLIO.artifact, sha256: sha256(bytes), bytes: bytes.length, header, table, rows, diagnostics, declaration }
}

export function procorePortfolioSource(csv: string, declaration?: SourceDeclaration): { source: SourceBundle; rows: PortfolioRow[]; inspection: CsvInspection } {
  const inspection = inspectProcorePortfolio(csv, { extractionScope: '', extractedAt: '', ...declaration, sourceSystem: 'Procore', verified: false })
  if (inspection.diagnostics.length) throw new DomainError('invalid_csv', inspection.diagnostics[0].message, 400, { inspection })
  const { sha256: hash, bytes: size, rows } = inspection
  return { rows, inspection, source: {
    diagnostics: [],
    artifacts: [{ name: PROCORE_PORTFOLIO.artifact, sha256: hash, size, original: { status: 'available', base64: Buffer.from(csv, 'utf8').toString('base64') } }],
    records: rows.map((row, index) => {
      const coordinates = {
        row: index + 2,
        columns: inspection.table[index].map((cell, i) => ({ field: inspection.header[i].value.trim(), column: i + 1, line: cell.location.line, character: cell.location.character })),
      }
      const payload = { ...row, source_declaration: inspection.declaration!, source_coordinates: coordinates }
      return { namespace: IMPORT_NAMESPACE, kind: PROCORE_PORTFOLIO.kind, sourceId: row.external_id, payload, payloadHash: sha256(canonicalJson(payload)), artifactHash: hash, location: { artifact: PROCORE_PORTFOLIO.artifact, row: index + 2 } }
    }),
  } }
}

export function procorePortfolioEffect(record: Parameters<ImportMapping['map']>[0], actor: Actor): ReturnType<ImportMapping['map']> {
  const row = record.payload as unknown as PortfolioRow
  const id = 'import-' + sha256(`${PROCORE_PORTFOLIO.kind}:${record.sourceId}`).slice(0, 32)
  const source: Stamp = { id: 'source:' + record.artifactHash, name: 'Procore Portfolio source', role: 'agent', at: 'source-undated' }
  const job: Job = {
    id, version: 1, name: row.title, client_email: '', address: row.site_address,
    status: 'quoting', created_by: source, quotes: [], schedules: [], diary: [],
    variations: [], orders: [], claims: [], approvals: [],
    import_evidence: {
      format: PROCORE_PORTFOLIO.kind, artifact_sha256: record.artifactHash, external_id: record.sourceId,
      stage: row.stage, dates: row.dates, acceptance_verified: false,
      reviewed_by: { id: actor.id, name: actor.name, role: actor.role },
    },
  }
  return { effects: [{ targetKind: 'construction-project', targetId: id, value: { data: canonicalJson(job), version: 1, attachments: [] } }] }
}
