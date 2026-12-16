import { NewJob } from './new-job'
import { CurrencyTotals } from './company'
import type { CurrencyTotal } from '../plinth/currency-report'
import { useState, type RefObject } from 'react'
import type { JobListItem } from '../plinth/job-fields'
import { jobFieldText, type ReportFieldDefinition } from '../plinth/report-field-model'
import { appearance } from '../appearance'
import { Badge, day, money } from './shared'
import { Icon } from './icons'
import { Page } from './shell'
import { contractTotal } from './job'
import { waiting } from './decisions'
import { limited } from './authority'

type Props = { jobs: JobListItem[]; fields: ReportFieldDefinition[]; editFields: boolean; totals: CurrencyTotal[]; all: number; query: string; manager: boolean; role: string; create: RefObject<HTMLElement | null>; onOpen: (id: string) => void; onCreated: () => Promise<void> }

type Filter = 'All jobs' | 'Active' | 'Quoting' | 'Waiting on you'

export function Jobs({ jobs, fields, editFields, totals, all, query, manager, role, create, onOpen, onCreated }: Props) {
  const [filter, setFilter] = useState<Filter>('All jobs')
  const records = jobs.map(job => ({ job, mine: limited(role) ? 0 : waiting(job, manager).filter(w => !w.onClient).length }))
  const groups = {
    'All jobs': records,
    Active: records.filter(({ job }) => job.status === 'active'),
    Quoting: records.filter(({ job }) => job.status !== 'active'),
    'Waiting on you': records.filter(({ mine }) => mine > 0),
  }
  const decisions = groups[filter].reduce((n, record) => n + record.mine, 0)
  const now = Date.now()
  return <Page title="Jobs" lead={appearance.jobsLead} aside={manager && totals.length > 0 && <CurrencyTotals totals={totals} />}>
    {jobs.length > 0 && <div className="job-filters" role="group" aria-label="Filter jobs">
      {(Object.keys(groups) as Filter[]).map(name => name === 'Waiting on you' && limited(role) ? null :
        <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>
          {name === 'Waiting on you' && <Icon name="spark" />}{name} <span>{groups[name].length}</span>
        </button>)}
      <p role="status">{groups[filter].length} of {jobs.length} jobs{decisions > 0 && ` · ${decisions} pending decision${decisions === 1 ? '' : 's'}`}</p>
    </div>}
    {all === 0 ? <section className="card empty-state"><span className="empty-icon" aria-hidden="true"><Icon name="folder" /></span><h2>{manager ? 'Start with an agreed job' : 'No jobs shared yet'}</h2><p>{manager ? 'Create the job, prepare its quote, then record the client’s acceptance.' : appearance.clientJobsEmpty}</p></section>
      : jobs.length === 0 ? <section className="card empty-state"><h2>No jobs match “{query}”</h2><p>Search covers the job details and records your current role can view.</p></section>
      : groups[filter].length === 0 ? <section className="card empty-state"><h2>No jobs in this filter</h2><button className="secondary" onClick={() => setFilter('All jobs')}>Show all jobs</button></section>
      : <ul className="job-grid" aria-label="Jobs">{groups[filter].map(({ job, mine }) => {
        const times = job.schedules.filter(s => s.status === 'booked').flatMap(s => [Date.parse(s.start), Date.parse(s.end)]), first = Math.min(...times), last = Math.max(...times)
        const next = [...job.schedules].filter(s => s.status === 'booked' && Date.parse(s.end) >= now).sort((a, b) => a.start.localeCompare(b.start))[0]
        return <li key={job.id}><button className="job-card" onClick={() => onOpen(job.id)}>
          <span className="job-symbol"><Icon name="folder" /></span>
          <span className="job-identity">
            <strong className="job-name">{job.name}</strong>
            <span className="muted">{job.address || 'Site address not entered'}</span>
            {job.client_email && <span className="muted">{job.client_email}</span>}
            {fields.map(field => {
              if (!job.custom_fields || !Object.hasOwn(job.custom_fields, field.id)) return null
              const value = jobFieldText(job.custom_fields[field.id])
              return value === '' ? null : <span className="muted" key={field.id}>{field.name}: {value}</span>
            })}
          </span>
          <span className="job-card-top"><Badge>{job.status}</Badge>{job.currency && job.currency !== 'USD' && <Badge status="historical">{`Historical ${job.currency}`}</Badge>}{mine > 0 && <span className="waiting-chip">{mine} waiting</span>}</span>
          <span className="job-value">{job.quotes.length > 0 && (!limited(role) || role === 'estimator') && <><span>{job.status === 'active' && !limited(role) ? 'Contract' : 'Latest quote'}</span><strong>{money(job.status === 'active' && !limited(role) ? contractTotal(job) : job.quotes.at(-1)?.total_cents, job.currency)}</strong></>}</span>
          <span className="job-next">
            <span>Next booking</span>
            <strong>{next ? `${day(next.start)} · ${next.trade}` : 'None booked'}</strong>
            {times.length > 0 && <span className="span-track" aria-label={`Booked ${day(first)} to ${day(last)}`}><span style={{ left: '0%', width: '100%' }} /><i style={{ left: `${Math.min(100, Math.max(0, (now - first) / (last - first || 1) * 100))}%` }} /></span>}
          </span>
          <span className="open-job">Open job <Icon name="chevron" /></span>
        </button></li>
      })}</ul>}
    {manager && <NewJob create={create} fields={editFields ? fields : []} onCreated={onCreated} onOpen={onOpen} />}
  </Page>
}
