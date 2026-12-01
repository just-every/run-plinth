import { useEffect, useState } from 'react'
import { leadStages, type Lead } from '../plinth/lead-model'
import { Action, api, Badge, Field, Form, ReadState } from './shared'
import { Page } from './shell'

type Estimator = {id: string; name: string}
type LeadList = {leads: Lead[]; estimators: Estimator[]; can_create: boolean; can_edit: boolean; can_convert: boolean}
type ContactMatch = {customer_id: string; customer_name: string; contact_id: string; contact_name: string; properties: {id: string; label: string; address: string}[]}
const stageLabel = {new: 'New', qualified: 'Qualified', proposal: 'Proposal', won: 'Won'}

function EstimatorField({estimators, selected}: {estimators: Estimator[]; selected?: string | null}) {
  return <label>Estimator<select name="estimator_id" defaultValue={selected ?? ''}>
    <option value="">Unassigned</option>
    {selected && !estimators.some(person => person.id === selected) && <option value={selected} disabled>Unavailable estimator</option>}
    {estimators.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
  </select></label>
}

function ProspectFields({lead}: {lead?: Lead}) {
  return <>
    <Field label="Project name" name="name" maxLength={200} defaultValue={lead?.name} />
    <Field label="Contact name" name="contact_name" maxLength={200} defaultValue={lead?.contact_name} />
    <Field label="Contact email" name="contact_email" type="email" maxLength={254} defaultValue={lead?.contact_email} />
    <Field label="Site address" name="address" maxLength={500} defaultValue={lead?.address} required={false} />
  </>
}

function AddLead({estimators, onSaved}: {estimators: Estimator[]; onSaved: (lead: Lead) => void}) {
  const [source, setSource] = useState('manual')
  return <section className="card"><h2>Add a lead</h2>
    <Form submit="Add lead" action={async form => {
      const {lead} = await api('/leads', Object.fromEntries(form))
      setSource('manual')
      onSaved(lead)
    }}><div className="fields">
      <ProspectFields />
      <label>Lead source<select name="source" value={source} onChange={event => setSource(event.target.value)}>
        <option value="manual">Manual</option><option value="referral">Referral</option>
      </select></label>
      {source === 'referral' && <Field label="Referring client" name="referred_by" maxLength={200} />}
      <EstimatorField estimators={estimators} />
      <Field label="Next action" name="next_action" maxLength={500} required={false} />
    </div></Form>
  </section>
}

function ConvertLead({lead, onSaved}: {lead: Lead; onSaved: (lead: Lead) => void}) {
  const path = '/leads/' + lead.id
  const [matches, setMatches] = useState<ContactMatch[]>([])
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  async function refresh() {
    setLoading(true)
    setError('')
    try { setMatches((await api(path + '/matches')).matches); setSelected('') }
    catch (cause) { setError((cause as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [path])
  const match = selected === '' ? undefined : matches[Number(selected)]
  return <>
    <ReadState label="Checking for customer contacts" loading={loading} error={error} retry={refresh} />
    {!loading && !error && <Form submit="Convert to job" reset={false} action={async form => {
      const {lead: converted} = await api(path + '/convert', {
        expected_version: lead.version,
        ...(match && {customer_id: match.customer_id, contact_id: match.contact_id, property_id: form.get('property_id')}),
      })
      onSaved(converted)
    }}>
      {matches.length > 0 ? <div className="fields">
        <label>Matching customer contact<select name="contact_match" required value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Select a contact</option>
          {matches.map((item, index) => <option key={item.customer_id + ':' + item.contact_id} value={index}>{item.contact_name} ({item.customer_name})</option>)}
        </select></label>
        {match && <label>Property<select key={selected} name="property_id" required defaultValue="">
          <option value="">Select a property</option>
          {match.properties.map(property => <option key={property.id} value={property.id}>{property.label} ({property.address})</option>)}
        </select></label>}
        {match && !match.properties.length && <p>Add the project site to this customer in Customers.</p>}
      </div> : <p>{lead.address ? 'Conversion will create a customer contact and property for this lead.' : 'Save a site address before converting this lead.'}</p>}
    </Form>}
  </>
}

export function Leads({manager, onOpen}: {manager: boolean; onOpen: (id: string) => void}) {
  const [list, setList] = useState<LeadList>()
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  async function refresh() {
    setLoading(true)
    setError('')
    try { setList(await api('/leads')) }
    catch (cause) { setError((cause as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])
  function saved(lead: Lead) {
    setList(current => current && ({...current, leads: current.leads.some(item => item.id === lead.id)
      ? current.leads.map(item => item.id === lead.id ? lead : item) : [lead, ...current.leads]}))
    setSelected(lead.id)
  }
  const lead = list?.leads.find(item => item.id === selected)
  return <Page title="Leads" lead={manager ? 'Track prospects and turn won leads into jobs.' : 'Track the leads assigned to you.'}>
    <ReadState label="Loading leads" loading={loading} error={error} retry={refresh} />
    {list?.can_create && <AddLead estimators={list.estimators} onSaved={saved} />}
    {list && <section className="card"><h2>Pipeline</h2>
      {list.leads.length ? <ul className="records">{list.leads.map(item => <li className="record" key={item.id}>
        <button type="button" className="secondary" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>{item.name}</button>
        {' '}<Badge status={item.stage}>{item.job_id ? 'Converted' : stageLabel[item.stage]}</Badge>
        {item.next_action && !item.job_id && <p>{item.next_action}</p>}
      </li>)}</ul> : <p>No leads yet.</p>}
    </section>}
    {lead && list && <section className="card" key={lead.id + ':' + lead.version}><h2>{lead.name}</h2>
      <p>{lead.contact_name} · {lead.contact_email}{lead.address && <> · {lead.address}</>}</p>
      <p>{lead.source === 'referral' ? <>Referral from {lead.referred_by}</> : 'Manual lead'}</p>
      {lead.job_id ? manager && <Action action={async () => onOpen(lead.job_id!)}>Open job</Action> : <>
        {list.can_edit && <Form submit="Save lead" reset={false} action={async form => {
          const result = await api('/leads/' + lead.id, {...Object.fromEntries(form), expected_version: lead.version}, 'PUT')
          saved(result.lead)
        }}><div className="fields">
          {manager && <ProspectFields lead={lead} />}
          <label>Stage<select name="stage" defaultValue={lead.stage} disabled={!manager && lead.stage === 'won'}>
            {leadStages.filter(stage => manager || stage !== 'won' || lead.stage === 'won').map(stage => <option key={stage} value={stage}>{stageLabel[stage]}</option>)}
          </select></label>
          {manager && <EstimatorField estimators={list.estimators} selected={lead.estimator_id} />}
          <Field label="Next action" name="next_action" maxLength={500} defaultValue={lead.next_action} required={false} />
        </div></Form>}
        {list.can_convert && lead.stage === 'won' && <ConvertLead lead={lead} onSaved={saved} />}
      </>}
    </section>}
  </Page>
}
