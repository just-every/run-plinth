import { RoomBoards } from './room-boards'
import { FollowupPreferences } from './followup-rules'
import { PlanWorkspace } from './plans'
import { JobDocuments } from './job-documents'
import { Submittals } from './submittals'
import { Satisfaction } from './satisfaction'
import { Meetings, DecisionSearch } from './meetings'
import { FinancialAccess } from './financial-access'
import { ReceiptExpenses } from './receipt-expenses'
import {SubcontractorRecords} from './subcontractor-records'
import { DailyWork } from './daily-work'
import { LinkedTodos } from './linked-todos'
import { Todos } from './todos'
import { Bids } from './bids'
import { BidComparisons } from './bid-comparison'
import { Handover } from './handover'
import { PunchWorkspace } from './punch'
import { RfiWorkspace } from './rfis'
import { Products } from './products'
import { Warranties } from './warranties'
import { ClientTimeline, Correspondence } from './correspondence'
import { Selections } from './selections'
import { useEffect, useRef, useState, type Ref } from 'react'
import type { Job } from '../plinth/model'
import { api, money, ReadState } from './shared'
import { limited, office } from './authority'
import { Icon } from './icons'
import { DecisionStrip } from './decisions'
import { Quotes, Changes } from './scope'
import { Schedule } from './schedule'
import { DailyLogs } from './site'
import { Orders, Billing } from './money'
import { JobCustomer } from './job-customer'
import { History } from './history'
import { Subcontracts } from './job-subcontracts'

export const sections = ['Timeline', 'Quote', 'Room boards', 'Plans', 'Documents', 'Schedule', 'Daily logs', 'Changes', 'Selections', 'Purchasing', 'Receipts', 'Billing', 'Customer', 'Warranty', 'RFIs', 'Punch', 'Bids', 'Today', 'To-dos', 'Handover', 'Messages', 'Meetings', 'Decision search', 'Financial review', 'History'] as const
export type Section = typeof sections[number]
export type JobProps = { job: Job; manager: boolean; role: string; refresh: () => Promise<void>; mutate: (path: string, body?: Record<string, unknown>) => Promise<any>; go: (section: Section) => void }
export const contractTotal = (job: Job) => (job.quotes.find(q => q.status === 'accepted')?.total_cents || 0) + job.variations.filter(v => v.status === 'approved').reduce((sum, v) => sum + v.amount_cents, 0)

const sectionGroups: Record<string, Section[]> = {
  'Daily work': ['Timeline', 'Schedule', 'Daily logs', 'Today', 'To-dos'],
  'Scope & design': ['Quote', 'Changes', 'Selections', 'Plans', 'Room boards', 'Documents'],
  'Costs & billing': ['Bids', 'Purchasing', 'Receipts', 'Billing', 'Financial review'],
  'Communication': ['Customer', 'Messages', 'Meetings', 'RFIs', 'Decision search'],
  'Closeout & records': ['Punch', 'Handover', 'Warranty', 'History'],
}

function JobSections({ available, open, changes, select }: {
  available: Section[]; open: Section; changes: number; select: (s: Section) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [canScroll, setCanScroll] = useState({ back: false, forward: false })
  const list = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const nav = list.current
    if (!nav || expanded) return
    const update = () => {
      const back = nav.scrollLeft > 1
      const forward = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1
      setCanScroll(previous => previous.back === back && previous.forward === forward ? previous : { back, forward })
    }
    const observer = new ResizeObserver(update)
    observer.observe(nav)
    nav.addEventListener('scroll', update)
    return () => { observer.disconnect(); nav.removeEventListener('scroll', update) }
  }, [expanded, available.length])
  useEffect(() => {
    const nav = list.current
    const current = nav?.querySelector<HTMLButtonElement>('[aria-current]')
    if (!nav || !current || expanded) return
    const offset = current.getBoundingClientRect().left - nav.getBoundingClientRect().left
    if (offset < 0 || offset + current.offsetWidth > nav.clientWidth) {
      nav.scrollLeft += offset - (nav.clientWidth - current.offsetWidth) / 2
    }
  }, [open, expanded])
  const scroll = (direction: -1 | 1) => {
    const nav = list.current
    if (nav) nav.scrollBy({ left: direction * nav.clientWidth * .8 })
  }
  const button = (s: Section) => <button type="button" key={s} aria-current={open === s ? 'page' : undefined}
    onClick={() => { setExpanded(false); select(s) }}>{s}
    {s === 'Changes' && changes > 0 && <span className="count" aria-label={`${changes} waiting`}>{changes}</span>}
  </button>
  return <div className={expanded ? 'section-picker expanded' : 'section-picker'} onKeyDown={event => {
    if (expanded && event.key === 'Escape') { setExpanded(false); toggle.current?.focus() }
  }}>
    {available.length > 1 && <button ref={toggle} className="section-toggle" type="button" aria-expanded={expanded}
      aria-controls="job-sections" onClick={() => setExpanded(!expanded)}>
      <Icon name={expanded ? 'close' : 'menu'} />{expanded ? 'Collapse' : 'All sections'}
    </button>}
    <a href="#job-content" className="skip-link">Skip job sections</a>
    {!expanded && canScroll.back && <button type="button" className="section-arrow back" aria-label="Previous sections" data-tip="Previous sections" onClick={() => scroll(-1)}><Icon name="chevron" /></button>}
    <nav className="tabs" id="job-sections" ref={list} aria-label="Job sections">
      {available.length <= 7 ? available.map(button) : Object.entries(sectionGroups).map(([label, items]) => {
        const visible = items.filter(s => available.includes(s))
        return visible.length > 0 && <div key={label} role="group" aria-label={label}>
          <strong>{label}</strong>{visible.map(button)}
        </div>
      })}
    </nav>
    {!expanded && canScroll.forward && <button type="button" className="section-arrow" aria-label="More sections" data-tip="More sections" onClick={() => scroll(1)}><Icon name="chevron" /></button>}
  </div>
}

function JobHeader({ job, role, onBack, heading, open, available, select }: {
  job: Job; role: string; onBack: () => void; heading: Ref<HTMLHeadingElement>
  open: Section; available: Section[]; select: (section: Section) => void
}) {
  const changes = job.variations.filter(v => v.status === 'draft').length
  return <header className="job-head">
    <div className="job-context">
      <button type="button" onClick={onBack}><Icon name="chevron" />All jobs</button>
      {['owner','admin','project_manager','client'].includes(role)&&<FollowupPreferences jobId={job.id}/>}
    </div>
    <h1 ref={heading} tabIndex={-1}>{job.name}</h1>
    <ul className="chips" aria-label="Job facts">
      <li><Icon name="pin" />{job.address || 'Site address not entered'}</li>
      <li><Icon name="money" />{job.status === 'active' ? limited(role)||!job.quotes.some(quote=>quote.status==='accepted')||job.portal_features&&!job.portal_features.includes('contracts')?'Active job':<>Contract {money(contractTotal(job), job.currency)}</> : 'Quote preparation'}</li>
      {job.client_email&&<li><Icon name="mail" />Client {job.client_email}</li>}
    </ul>
    <JobSections open={open} changes={changes} select={select}
      available={available} />
  </header>
}

export function JobWorkspace({ id, role, customRole, onBack, onChange }: {id: string; role: string; customRole: boolean; onBack: () => void; onChange: () => Promise<void>}) {
  const [job, setJob] = useState<Job>(), [section, setSection] = useState<Section>(), [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const heading = useRef<HTMLHeadingElement>(null), currentId = useRef(id)
  currentId.current = id
  const manager = office(role)
  const canUseTimeline = role === 'client' || (manager && !customRole)
  async function refresh() {
    setLoading(true); setError('')
    try { const result = await api('/jobs/' + id); if (currentId.current === id) setJob(result.job) }
    catch (cause) { if (currentId.current === id) setError(cause instanceof Error ? cause.message : 'Could not read this job.'); throw cause }
    finally { if (currentId.current === id) setLoading(false) }
  }
  useEffect(() => { const tab = new URLSearchParams(window.location.search).get('tab'); setJob(undefined); setSection(sections.find(s => s === tab)); refresh().catch(e => setError(e.message)) }, [id])
  useEffect(() => { if (!section) return; const url = new URL(window.location.href); url.searchParams.set('tab', section); window.history.replaceState(null, '', url) }, [section])
  useEffect(() => { heading.current?.focus() }, [job?.id])
  async function mutate(path: string, body: Record<string, unknown> = {}) {
    try {
      const result = await api('/jobs/' + id + path, { ...body, expected_version: job?.version })
      if (result.job) setJob(result.job); else await refresh()
      await onChange().catch(() => {}); return result
    } catch (e) { await refresh().catch(() => {}); throw e }
  }
  if (!job) return <ReadState label="Opening job" loading={loading} error={error} retry={refresh}/>
  const open = section ?? (role === 'client' ? 'Timeline' : role === 'bookkeeper' || role === 'reader' ? 'Financial review' : role === 'estimator' ? 'Quote' : limited(role) ? 'Today' : job.status === 'active' ? 'Schedule' : 'Quote')
  const clientSection:Partial<Record<Section,string>>={Quote:'contracts',Documents:'documents',Schedule:'schedule','Daily logs':'photos',Changes:'changes',Selections:'selections',Billing:'billing','To-dos':'todos',Handover:'handover',Punch:'punch'}
  const roleSections:Record<string,readonly Section[]>={estimator:['Plans','Quote','Bids','To-dos'],superintendent:['Plans','Today','Schedule','Daily logs','Punch','To-dos'],crew:['Plans','Today','Schedule','Daily logs','Punch','To-dos'],bookkeeper:['Financial review'],reader:['Financial review']}
  const sectionAllowed=(s:Section)=>s==='Timeline'?canUseTimeline:s==='Receipts'?job.status==='active'&&(job.currency??'USD')==='USD'&&(manager||role==='crew'||role==='superintendent'):s==='Room boards'?role==='owner':s==='Plans'?role!=='client'&&role!=='bookkeeper'&&role!=='reader':s==='Meetings'?true:s==='Handover'&&role==='client'?(!job.portal_features||job.portal_features.includes('handover')||job.portal_features.includes('warranty')):limited(role)?roleSections[role]!.includes(s):manager||s==='History'||s==='Messages'||s==='Decision search'||!job.portal_features||!!clientSection[s]&&job.portal_features.includes(clientSection[s]!)
  const props: JobProps = { job, manager, role, mutate, refresh, go: setSection }
  const available = sections.filter(s => (!['Customer','Warranty','RFIs','Bids','Today'].includes(s) || manager || limited(role))&&sectionAllowed(s))
  return <div className="job">
    <JobHeader job={job} role={role} onBack={onBack} heading={heading} open={open} available={available} select={setSection} />
    {!sectionAllowed(open)?<p id="job-content" tabIndex={-1} role="alert" className="notice">This feature is not available for your access.</p>:<div className="job-body" id="job-content" tabIndex={-1}>
      {error && <ReadState label="Refreshing job" loading={loading} error={error} retry={refresh}/>}
      {!limited(role) && <DecisionStrip job={job} manager={manager} go={setSection} />}
      {open === 'Timeline' && <ClientTimeline key={job.id} {...props}/>}
      {open === 'Financial review' && <FinancialAccess {...props}/>}
      {open === 'Receipts' && <ReceiptExpenses key={job.id} {...props}/>}
      {open === 'Room boards' && role==='owner' && <RoomBoards {...props}/>}
      {open === 'Plans' && <PlanWorkspace jobId={job.id}/>}
      {open === 'Documents' && <JobDocuments key={job.id} jobId={job.id} onChange={refresh}/>}
      {open === 'Quote' && <Quotes {...props} />}
      {open === 'Schedule' && <Schedule {...props} />}
      {open === 'Daily logs' && <DailyLogs {...props} />}
      {open === 'Changes' && <Changes {...props} />}
      {open === 'Selections' && <Selections {...props} />}
      {open === 'Purchasing' && <>{manager&&<Products job={job} mutate={mutate}/>}<Orders {...props} />{manager&&<Submittals job={job} refresh={refresh}/>}<Subcontracts {...props} />{manager&&<SubcontractorRecords jobId={job.id}/>}</>}
      {open === 'Billing' && <Billing {...props} />}
      {open === 'Customer' && manager && <JobCustomer {...props} />}
      {open === 'RFIs' && manager && <RfiWorkspace {...props}/>}
      {open === 'Warranty' && manager && <Warranties {...props} />}
      {open === 'Punch' && <PunchWorkspace {...props}/>}
      {open === 'Bids' && (manager || role === 'estimator') && <><Bids {...props}/>{manager&&<BidComparisons {...props}/>}</>}
      {open === 'Today' && (manager || limited(role)) && <DailyWork {...props}/>}
      {open === 'To-dos' && <Todos job={job}/>}
      {open === 'Handover' && <>{(!job.portal_features||job.portal_features.includes('handover'))&&<Handover {...props}/>}<Satisfaction {...props}/></>}
      {open === 'Messages' && <Correspondence {...props} openTimeline={canUseTimeline ? () => setSection('Timeline') : undefined}/>}
      {open === 'Meetings' && <Meetings {...props}/>}
      {open === 'Decision search' && <DecisionSearch {...props}/>}
      {open === 'History' && <History {...props} onErased={onBack} />}
      {manager && <LinkedTodos job={job} section={open}/>}
    </div>}
  </div>
}
