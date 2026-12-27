import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { parseFragment } from 'parse5'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Read the actual job sections with disposable records. No session, effects or form submissions.
async function readViews() {
  const cache = join(process.cwd(), '.cache')
  await mkdir(cache, { recursive: true })
  const dir = await mkdtemp(join(cache, 'claim-review-')), outfile = join(dir, 'review.mjs')
  try {
    await build({ outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', external: ['react', 'react-dom'],
      stdin: { resolveDir: process.cwd(), contents: `
        export { others } from './src/demo/others'
        export { demoCalendar } from './src/demo/calendar'
        export { reconcile } from './src/plinth/claims'
        export { claimPosition } from './src/plinth/claim-position'
        export { Billing } from './src/ui/money'
        export { DecisionStrip } from './src/ui/decisions'
        export { AmountPreview } from './src/ui/claim-review'
        export { ProspectiveBilling } from './src/ui/actuals-refresh'
      ` } })
    return await import(pathToFileURL(outfile))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
const { others, demoCalendar, reconcile, claimPosition, Billing, DecisionStrip, AmountPreview, ProspectiveBilling } = await readViews()
const stamp = day => ({ name: 'Office', at: `2026-10-${day}T16:00:00Z` })
const markup = (view, props) => renderToStaticMarkup(createElement(view, { manager: true, role: 'project_manager', ...props }))
const words = node => node.value ?? (node.childNodes ?? []).map(words).join(' ')
const read = (view, props) => words(parseFragment(markup(view, props))).replace(/\s+/g, ' ')
const active = { status: 'active', currency: 'USD', schedules: [], diary: [], orders: [], approvals: [], claims: [] }

test('An inherited cumulative draft keeps its scope, excludes proposals and distinguishes corrected work on return', () => {
  const { steps } = others(demoCalendar(new Date('2026-10-19T14:00:00Z')))[0]
  const records = kind => steps.filter(step => step.do === kind)
  const lines = records('quote')[0].lines.map(([description, price]) => ({
    description, quantity: 1, unit_cents: price, total_cents: price,
  }))
  const quote = { id: 'kitchen', status: 'accepted', revision: 1, total_cents: lines.reduce((n, line) => n + line.total_cents, 0), lines }
  const [first, next] = records('bill')
  const prior = { id: first.key, status: 'exported', prepared_by: stamp(10), description: first.description, cumulative_cents: first.cumulative,
    reconciliation: reconcile({ ...active, quotes: [quote], variations: [] }, first.cumulative) }
  const before = { ...active, quotes: [quote], variations: [], claims: [prior] }
  const earlier = { id: 'earlier', status: 'draft', prepared_by: stamp(11), description: 'Before scope review', cumulative_cents: next.cumulative,
    reconciliation: reconcile(structuredClone(before), next.cumulative) }
  const variations = records('change').map(v => ({ id: v.key, description: v.description, amount_cents: v.cents,
    ...(v.key === 'quartz' ? { status: 'approved', prepared_by: stamp(11), approved_by: stamp(12) } : { status: 'draft', prepared_by: stamp(13) }) }))
  const observation = { task_id: 'wall', actual_start: stamp(10).at, evidence: 'Site tally' }
  const job = { ...before, variations, claims: [prior, earlier], schedules: [{ id: 'wall', description: 'Wall cabinets' }],
    schedule_actuals: [
      { ...observation, id: 'count', recorded_by: stamp(11), installed: { quantity: '8', unit: 'units' } },
      { ...observation, id: 'recount', recorded_by: stamp(15), supersedes: 'count', installed: { quantity: '6', unit: 'units' } },
    ] }
  const r = reconcile(structuredClone(job), next.cumulative)
  job.claims.push({ ...earlier, id: next.key, prepared_by: stamp(14), description: next.description, reconciliation: r })
  const saved = structuredClone(job)
  assert.deepEqual([r.base_cents, r.variation_cents, r.contract_cents, r.previous_cents, r.cumulative_cents, r.current_cents, r.remaining_cents],
    [6_400_000, 285_000, 6_685_000, 1_850_000, 3_900_000, 2_050_000, 2_785_000])
  assert.deepEqual(r.variations, [{ id: 'quartz', amount_cents: 285_000 }])
  const billing = read(Billing, { job })
  assert.match(billing, /Balance before drafts \$48,350\.00/)
  assert.match(billing, /Under-cabinet lighting .*Proposal · excluded · \$780\.00/)
  assert.match(billing, /Current evidence · 6 units .*After the recorded change decision .*Superseded evidence · 8 units .*Before the recorded change decision/)
  assert.match(billing, /Latest draft .*no line allocations\. .*Earlier draft .*Out of date · approved scope .*Contract at preparation \$64,000\.00/)
  assert.equal(billing.match(/Field evidence was recorded after this draft/g)?.length, 2)
  const preview = read(AmountPreview, { job, position: claimPosition(job), cumulative: next.cumulative })
  assert.match(preview, /This pay app \$20,500\.00 Balance to finish \$27,850\.00 .*already a draft/)
  assert.deepEqual(job, saved)
})

test('Coded progress starts from approved work and storage even with a later draft at the same cost code', () => {
  // The demolition, framing and handrail example in sov.test.mjs, with two delivery references.
  const orders = ['boards', 'posts'].map((id, i) => ({ id, status: 'issued', supplier: 'Timber', description: 'Framing stock', amount_cents: 20_000,
    receipts: [{ id: 'delivery-' + i, recorded_by: stamp(12), reference: 'Ticket-' + i, amount_cents: [6_000, 14_000][i] }] }))
  const rail = { id: 'rail', revision: 1, description: 'Handrail', status: 'approved', amount_cents: 11_000, approved_by: stamp(12) }
  const lines = ['Demolition', 'Framing', 'Handrail'].map((description, i) => ({
    id: ['quote:demo', 'quote:framing', 'variation:rail'][i], description, cost_code: i ? '06-100' : '02-410',
    scheduled_cents: [100_000, 220_000, 11_000][i], source: i === 2 ? { kind: 'variation', id: 'rail', revision: 1 } : { kind: 'quote', id: 'porch', revision: 1 },
  }))
  const quote = { id: 'porch', revision: 1, status: 'accepted', total_cents: 320_000,
    lines: lines.slice(0, 2).map(l => ({ id: l.id.slice(6), description: l.description, cost_code: l.cost_code,
      quantity: 1, unit_cents: l.scheduled_cents, total_cents: l.scheduled_cents })) }
  const revision = { id: 'values', revision: 1, contract_cents: 331_000, lines }
  const job = { ...active, claims: [], orders, quotes: [quote], variations: [rail], sov: [revision] }
  function record(status, day, completed, stored, previous) {
    const progress = lines.map((line, i) => {
      const total = completed[i] + (i === 1 ? stored : 0)
      return { ...line, completed_cents: completed[i], stored_cents: i === 1 ? stored : 0, previous_cents: previous[i],
        total_cents: total, current_cents: total - previous[i], balance_cents: line.scheduled_cents - total,
        order_ids: i === 1 ? orders.map(o => o.id) : [], stored_orders: i === 1 ? orders.map((o, j) =>
          ({ id: o.id, receipts: o.receipts, allocated_cents: j ? stored - 6_000 : 6_000 })) : [] }
    })
    const cumulative = progress.reduce((n, row) => n + row.total_cents, 0)
    return { id: status, description: 'Porch ' + day, status, prepared_by: stamp(day), cumulative_cents: cumulative,
      reconciliation: reconcile(structuredClone(job), cumulative), sov: { sov_revision: revision, lines: progress } }
  }
  job.claims.push(record('approved', 13, [50_000, 40_000, 11_000], 20_000, [0, 0, 0]))
  job.claims.push(record('draft', 16, [100_000, 90_000, 11_000], 10_000, [50_000, 60_000, 11_000]))
  assert.match(read(DecisionStrip, { job }), /1 draft and 1 approved pay app .*\$900\.00 this period/)
  const billing = read(Billing, { job })
  assert.match(billing, /Handrail .*\$0\.00 this period for this change/)
  assert.match(billing, /Framing .*Prior earned \$600\.00 .*This application \$400\.00 .*Receipt Ticket-0 .*Receipt Ticket-1/)
  assert.match(billing, /Unsaved gross preview .*Previously billed \$1,210\.00 .*This pay app \$0\.00 Balance to finish \$2,100\.00/)
  const picker = markup(Billing, { job }).match(/<select [^>]*name="quote:framing-orders".*?<\/select>/s)[0]
  const choices = parseFragment(picker).childNodes[0].childNodes.filter(option => option.attrs.some(a => a.name === 'selected'))
  assert.deepEqual(choices.map(words), ['PO boards · Timber · Framing stock', 'PO posts · Timber · Framing stock'])
  const projection = read(ProspectiveBilling, { app: { lines: job.claims[0].sov.lines, scheduled_cents: 331_000, previous_cents: 121_000, completed_cents: 101_000,
    stored_cents: 20_000, total_cents: 121_000, current_cents: 0, balance_cents: 210_000 } })
  assert.match(projection, /Stored materials by line .*Framing .*Receipt Ticket-0 .*Receipt Ticket-1/)
  assert.match(projection, /Prospective cumulative \$1,210\.00 Prospective current \$0\.00 Projected balance to finish \$2,100\.00/)
})
