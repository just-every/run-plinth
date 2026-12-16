import { useEffect, useState } from 'react'
import type { Company } from '../plinth/company'
import type { CurrencyTotal } from '../plinth/currency-report'
import { api, Field, Form, money } from './shared'

/** Company setup: USD business, default IANA job time zone, US address and phone. */
export function CompanySetup() {
  const [company, setCompany] = useState<Company | null>(), [error, setError] = useState('')
  useEffect(() => { api('/company').then(r => setCompany(r.company)).catch(e => setError(e.message)) }, [])
  if (company === undefined) return error ? <p role="alert" className="error">{error}</p> : null
  const a = company?.address
  return <section className="card narrow" aria-labelledby="company-title"><h2 id="company-title">Company setup</h2>
    <p className="card-lead">New jobs, estimates, costs and billing are in USD. New jobs start in this time zone; each job keeps its own.{company?.phone_display && <> Phone {company.phone_display} · {company.time_zone}</>}</p>
    <Form reset={false} submit="Save company setup" action={async f => {
      const file = f.get('invoice_logo')
      const logo: { invoice_logo?: { base64: string } | null } = {}
      if (file instanceof File && file.size) {
        if (file.size > 64 * 1024) throw new Error('Invoice logo must be a PNG or JPEG up to 64 KiB.')
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1]!)
          reader.onerror = () => reject(new Error('Could not read the invoice logo.'))
          reader.readAsDataURL(file)
        })
        logo.invoice_logo = { base64 }
      } else if (f.has('remove_invoice_logo')) {
        logo.invoice_logo = null
      }
      const r = await api('/company', {
        expected_version: company?.version ?? 0, name: f.get('name'), time_zone: f.get('time_zone'), phone: f.get('phone'),
        address: { line1: f.get('line1'), line2: f.get('line2'), city: f.get('city'), state: f.get('state'), zip: f.get('zip') },
        invoice_prefix: f.get('invoice_prefix'), ...logo
      }, 'PUT')
      setCompany(r.company)
    }}>
      <div className="fields"><Field name="name" label="Company name" defaultValue={company?.name ?? ''} /><Field name="time_zone" label="Time zone (IANA)" placeholder="America/Chicago" defaultValue={company?.time_zone ?? ''} /><Field name="phone" label="Phone" type="tel" placeholder="(512) 555-0142" defaultValue={company?.phone_display ?? ''} />
        <Field name="line1" label="Street address" defaultValue={a?.line1 ?? ''} /><Field name="line2" label="Address line 2" required={false} defaultValue={a?.line2 ?? ''} /><Field name="city" label="City" defaultValue={a?.city ?? ''} /><Field name="state" label="State" maxLength={2} placeholder="TX" defaultValue={a?.state ?? ''} /><Field name="zip" label="ZIP code" inputMode="numeric" placeholder="78701" defaultValue={a?.zip ?? ''} /></div>
      <div className="fields" key={company?.version}>
        <Field name="invoice_prefix" label="Invoice number prefix" required={false} maxLength={20} placeholder="INV" defaultValue={company?.invoice_prefix ?? ''} />
        <Field name="invoice_logo" label="Invoice logo (PNG or JPEG, up to 64 KiB)" type="file" accept="image/png,image/jpeg" required={false} />
        {company?.invoice_logo && <label><input type="checkbox" name="remove_invoice_logo" /> Remove current invoice logo</label>}
      </div>
      <p className="muted">These settings apply when an invoice is issued. Leave the prefix blank to use INV.</p>
    </Form></section>
}
/** One line per currency: historical AUD jobs are reported apart from USD, never added in. */
export function CurrencyTotals({ totals }: { totals: CurrencyTotal[] }) {
  if (!totals.length) return null
  return <section className="currency-totals" aria-labelledby="currency-totals">
    <h2 className="visually-hidden" id="currency-totals">Totals by currency</h2>
    {totals.map(t => <dl key={t.currency}>
      <div><dt>{t.currency}{t.historical ? ' · historical' : ''}</dt><dd>{t.jobs} job{t.jobs === 1 ? '' : 's'}</dd></div>
      <div><dt>Contracts</dt><dd>{money(t.contract_cents, t.currency)}</dd></div>
      <div><dt>Open quotes</dt><dd>{money(t.quoted_cents, t.currency)}</dd></div>
      <div><dt>Billed</dt><dd>{money(t.billed_cents, t.currency)}</dd></div>
    </dl>)}
  </section>
}
