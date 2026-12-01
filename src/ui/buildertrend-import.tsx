import { useState } from 'react'
import { Action, api, Form } from './shared'

const sourceLabels: Record<string, string> = {
  status: 'Job status', type: 'Job type', contract: 'Contract type',
  projected_start: 'Projected start', actual_start: 'Actual start',
  projected_completion: 'Projected completion', actual_completion: 'Actual completion',
}

interface Preview {
  fingerprint?: string
  canAdopt: boolean
  rows: { name: string; address: string; client_name: string; client_email: string; source_details: Record<string, string>; source_coordinates: { row: number } }[]
  diagnostics: { severity: string; message: string; location?: { row?: number } }[]
  coverage?: { rows: { row: number; disposition: string; reason: string }[] }
}

export function BuildertrendImport({ onChange }: { onChange: () => Promise<void> }) {
  const [review, setReview] = useState<{ file: { name: string; base64: string }; preview: Preview }>()
  const preview = review?.preview
  return <section className="card">
    <div className="card-head"><h2>Buildertrend Jobs List</h2></div>
    <p className="card-lead">From Buildertrend, open Jobs → Jobs List and export to Excel. Plinth imports job details as drafts for review.</p>
    <Form submit="Preview Buildertrend export" reset={false} action={async form => {
      setReview(undefined)
      const upload = form.get('buildertrend')
      if (!(upload instanceof File) || !upload.size) throw new Error('Choose the Jobs List Excel file.')
      if (upload.size > 262_144) throw new Error('Choose an export no larger than 256 KiB.')
      const bytes = new Uint8Array(await upload.arrayBuffer())
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      const file = { name: upload.name, base64: btoa(binary) }
      const preview: Preview = await api('/imports/buildertrend/preview', file)
      setReview({ file, preview })
    }}><label>Jobs List Excel file<input name="buildertrend" type="file" accept=".xlsx" required onChange={() => setReview(undefined)} /></label></Form>
    {review && preview && <div className="preview">
      <h3>Draft jobs in {review.file.name}</h3>
      <ol className="rows">{preview.rows.map(row => <li className="row" key={row.source_coordinates.row}><div className="row-main">
        <strong>{row.name}</strong><span className="muted">{[row.address, row.client_name, row.client_email].filter(Boolean).join(' · ')}</span>
        <span className="muted">{Object.entries(row.source_details).map(([key, value]) => `${sourceLabels[key]} ${value}`).join(' · ')}</span>
      </div></li>)}</ol>
      {preview.diagnostics.length > 0 && <ul aria-label="Buildertrend import diagnostics">{preview.diagnostics.map((item, i) => <li key={i}>
        {item.location?.row ? `Row ${item.location.row} · ` : ''}{item.message}
      </li>)}</ul>}
      {preview.coverage?.rows.filter(row => ['conflict', 'erased'].includes(row.disposition)).map(row => <p key={row.row}>Row {row.row} · {row.reason}</p>)}
      {preview.canAdopt && <Action className="primary" action={async () => {
        await api('/imports/buildertrend/commit', { ...review.file, fingerprint: preview.fingerprint })
        setReview(undefined)
        await onChange()
      }}>Approve Buildertrend drafts</Action>}
    </div>}
  </section>
}
