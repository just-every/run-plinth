import { useEffect, useState } from 'react'
import type { Job, Quote } from '../plinth/model'
import type { ScheduleTemplate } from '../plinth/schedule-baseline-model'
import type { ProposalView } from '../plinth/quote-proposal-model'
import type { JobProps } from './job'
import { api, Badge, cents, Field, Form, money } from './shared'
import { fromLocalInput, jobZone, scheduleInstant } from './schedule-views'
export type ProposalSigner = { id: string; name: string; email: string }
export type ProposalInbox = { proposals: ProposalView[]; person_id: string; signers: ProposalSigner[] }

export function QuoteAcceptance({job,quote,mutate,signers,pending,presented}:{job:Job;quote:Quote;mutate:JobProps['mutate'];signers:ProposalSigner[];pending:boolean;presented:boolean}) {
 const [templates,setTemplates]=useState<ScheduleTemplate[]>([]),[choice,setChoice]=useState(''),[preview,setPreview]=useState<any>(),[error,setError]=useState('')
 const [route,setRoute]=useState('external')
 useEffect(()=>{api('/schedule-templates').then(r=>setTemplates(r.templates.filter((t:ScheduleTemplate)=>!t.archived))).catch(e=>setError(e.message))},[])
 const zone=jobZone(job),path='/quotes/'+quote.id
 const codes=[...new Set(quote.lines.filter(l=>l.included!==false).map(l=>l.cost_code??'Unassigned'))]
 const build=(f:FormData)=>({template_id:choice,start:fromLocalInput(String(f.get('start')),zone)})
 const budget=(f:FormData)=>({
  allowances:codes.map(code=>({cost_code:code,amount_cents:cents(f.get('allowance:'+code))})),
  commitment_plan:codes.map(code=>({cost_code:code,amount_cents:cents(f.get('commitment:'+code)),description:f.get('plan:'+code)})),
 })
 const allocations=codes.map(code=><section key={code}><h4>{code}</h4><Field label={`Original allowance: ${code}`} name={'allowance:'+code} defaultValue="0.00" inputMode="decimal"/><Field label={`Planned commitments: ${code}`} name={'commitment:'+code} defaultValue="0.00" inputMode="decimal"/><Field label={`Commitment plan reference: ${code}`} name={'plan:'+code} defaultValue="No vendor commitment planned at acceptance"/></section>)
 if(pending)return <p className="notice">The designated clients can sign in the Quote tab. Prepare a new quote revision if the offer needs to change.</p>
 return <section className="inline-form">
 {!presented&&<label>Acceptance route<select value={route} onChange={e=>setRoute(e.target.value)}><option value="external">Record external acceptance</option><option value="online">Present for online signature</option></select></label>}
 {route==='online'&&!presented ? <>
  <p>Present the current fixed-price revision in the client portal. Every designated client must sign before expiry. The final signature activates the job and freezes the reviewed budget and billing baseline.</p>
  {signers.length===0 ? <p>Invite a client account in People &amp; access and grant that contact access to this job before presenting a proposal.</p> :
  <Form submit="Present fixed-price proposal" action={async f=>mutate(path+'/present',{
   signer_ids:f.getAll('signer_ids'),expires_at:fromLocalInput(String(f.get('expires_at')),zone),
   no_tasks_reason:f.get('no_tasks_reason'),budget:budget(f),
  })}>
   <fieldset><legend>Designated client signers</legend>{signers.map(signer=><label className="check" key={signer.id}><input type="checkbox" name="signer_ids" value={signer.id}/>{signer.name} · {signer.email}</label>)}</fieldset>
   <Field label={`Proposal expiry (${zone})`} name="expires_at" type="datetime-local"/>
   <Field label="Reason for scheduling work separately" name="no_tasks_reason"/>
   {allocations}
  </Form>}
 </> : <>
  <p>Record how you received the client’s acceptance. Freeze the original budget and billing plan with an explicit schedule choice. Missing costs remain unknown and uncoded lines stay Unassigned.</p>{error&&<p role="alert">{error}</p>}
  <label>Acceptance schedule choice<select value={choice} onChange={e=>{setChoice(e.target.value);setPreview(undefined)}} required><option value="">Choose explicitly</option><option value="none">No tasks at acceptance</option>{templates.map(t=><option value={t.id} key={t.id}>{t.name} · v{t.version}</option>)}</select></label>
  {choice&&choice!=='none'&&<Form reset={false} submit="Preview acceptance schedule" action={async f=>{const input=build(f);const r=await mutate(path+'/plan-preview',input);setPreview({input,digest:r.preview.digest,tasks:r.preview.tasks})}}><div onChange={()=>setPreview(undefined)}><Field label={`Acceptance template start (${zone})`} name="start" type="datetime-local"/></div></Form>}
  {preview&&<section><h4>Reviewed acceptance schedule</h4>{preview.tasks.map((t:any)=><p key={t.id}>{t.description} · {scheduleInstant(t.start,zone)} – {scheduleInstant(t.end,zone)}</p>)}</section>}
  <Form submit="Record client acceptance" action={async f=>{
   if(!choice)throw new Error('Choose the acceptance schedule.')
   if(choice!=='none'&&!preview)throw new Error('Preview the chosen schedule first.')
   return mutate(path+'/accept',{method:f.get('method'),evidence:f.get('evidence'),schedule_choice:choice==='none'?{kind:'none',reason:f.get('no_tasks_reason')}:{kind:'template',input:{...preview.input,digest:preview.digest}},budget:budget(f)})
  }}>
   <label>Acceptance method<select name="method"><option value="email">Email</option><option value="signed">Signed agreement recorded externally</option><option value="phone">Phone</option><option value="in person">In person</option></select></label><Field label="Client acceptance reference" name="evidence"/>
   {choice==='none'&&<Field label="No-tasks reason" name="no_tasks_reason"/>}
   {allocations}
  </Form>
 </>}</section>
}

export function QuoteProposals({job,inbox,manager,mutate}:{job:Job;inbox:ProposalInbox;manager:boolean;mutate:JobProps['mutate']}) {
 if(!inbox.proposals.length)return null
 return <section aria-label="Fixed-price proposals">
  {inbox.proposals.toReversed().map(row=>{
   const { document, digest, status, signatures }=row
   const path='/quotes/'+row.id,zone=jobZone(job)
   const signer=document.signers.find(signer=>signer.id===inbox.person_id)
   const signed=signatures.some(signature=>signature.signed_by.id===inbox.person_id)
   return <article className="record" key={row.id}>
    <div className="record-head"><h3>Fixed-price proposal · Revision {document.revision}</h3><Badge>{status}</Badge></div>
    <p>{document.company} · {document.job_name}{document.address&&<> · {document.address}</>}<br/>Presented by {document.presented_by.name}. Expires {scheduleInstant(document.expires_at,zone)}.</p>
    <table className="lines estimate-lines"><thead><tr><th scope="col">Scope</th><th scope="col">Quantity</th><th scope="col">Fixed price</th></tr></thead><tbody>
     {document.lines.map((line,index)=><tr key={index}><td>{line.description}</td><td>{line.quantity} {line.unit}</td><td>{money(line.total_cents,document.currency)}</td></tr>)}
    </tbody><tfoot><tr><th scope="row" colSpan={2}>Total</th><td>{money(document.total_cents,document.currency)}</td></tr></tfoot></table>
    {document.notes&&<p style={{whiteSpace:'pre-wrap'}}>{document.notes}</p>}
    {document.inclusions.length>0&&<><h4>Inclusions</h4><ul>{document.inclusions.map((term,i)=><li key={i}>{term}</li>)}</ul></>}
    {document.exclusions.length>0&&<><h4>Exclusions</h4><ul>{document.exclusions.map((term,i)=><li key={i}>{term}</li>)}</ul></>}
    <ul aria-label="Designated signers">{document.signers.map(person=>{
     const signature=signatures.find(signature=>signature.signed_by.id===person.id)
     return <li key={person.id}>{person.name} · {signature ? 'Signed '+scheduleInstant(signature.signed_by.at,zone) : 'Awaiting signature'}</li>
    })}</ul>
    {row.decision&&<p>{row.decision.by.name} · {row.decision.reason}</p>}
    {status==='signed'&&<p><a href={`/api/plinth/jobs/${job.id}${path}/document.html`} download>Download signed proposal</a></p>}
    {status==='presented'&&!manager&&signer&&<>
     {!signed&&<Form submit="Sign fixed-price proposal" action={f=>mutate(path+'/sign',{digest,name:f.get('name'),confirm:f.get('confirm')==='on'})}>
      <Field label={`Type your account name to sign (${signer.name})`} name="name"/>
      <label className="check"><input type="checkbox" name="confirm" required/>{document.consent}</label>
     </Form>}
     <details><summary>Decline or request a revision</summary><Form submit="Record proposal decision" action={f=>mutate(path+'/'+f.get('decision'),{digest,reason:f.get('reason')})}>
      <label>Decision<select name="decision"><option value="decline">Decline</option><option value="request-revision">Request revision</option></select></label>
      <Field label="Decision reason" name="reason"/>
     </Form></details>
    </>}
   </article>
  })}
 </section>
}

export function BudgetComparison({job}:{job:Job}) {
 const original=job.budgets?.[0],current=job.budgets?.at(-1);if(!original||!current)return null
 return <section className="card"><h2>Original and revised budget</h2><p>Revision {current.revision} · original contract {money(original.contract_cents,job.currency)} · revised contract {money(current.contract_cents,job.currency)}. Planned commitments are a plan, not issued orders.</p><p>{original.schedule.kind==='none'?`No tasks at acceptance: ${original.schedule.reason}`:`Acceptance template: ${original.schedule.application.template_name} · version ${original.schedule.application.template_version}`}</p>
 {current.codes.map(code=>{const old=original.codes.find(c=>c.cost_code===code.cost_code);const cost=(value:number|null|undefined)=>value==null?'Unknown':money(value,job.currency);return <section className="record" key={code.cost_code}><h3>{code.cost_code}</h3><dl className="reconciliation"><div><dt>Original / revised revenue</dt><dd>{money(old?.revenue_cents??0,job.currency)} / {money(code.revenue_cents,job.currency)}</dd></div><div><dt>Original / revised cost budget</dt><dd>{cost(old?.cost_cents)} / {cost(code.cost_cents)}</dd></div><div><dt>Original allowance</dt><dd>{money(code.allowance_cents,job.currency)}</dd></div><div><dt>Planned commitments</dt><dd>{money(code.commitment_plan_cents,job.currency)}</dd></div></dl></section>})}
 <details><summary>Frozen billing baseline and revised selling lines</summary>{current.billing_lines.map(l=><p key={l.id}>{l.cost_code} · {l.description} · {money(l.scheduled_cents,job.currency)}</p>)}</details></section>
}
