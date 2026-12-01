import { need, stamp, text, type Actor, type Input, type Stamp } from './model'

export const leadStages = ['new', 'qualified', 'proposal', 'won'] as const
export type LeadStage = typeof leadStages[number]

export interface Lead {
 id: string
 version: number
 name: string
 contact_name: string
 contact_email: string
 address: string
 source: 'manual' | 'referral'
 referred_by: string
 estimator_id: string | null
 stage: LeadStage
 next_action: string
 created_by: Stamp
 job_id?: string
}

function prospect(input: Input) {
 const email = text(input.contact_email, 'Contact email', 254).toLowerCase()
 need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Provide a contact email')
 return {
  name: text(input.name, 'Project name', 200),
  contact_name: text(input.contact_name, 'Contact name', 200), contact_email: email,
  address: text(input.address, 'Site address', 500, true),
 }
}

export function createLead(input: Input, actor: Actor): Lead {
 const {source = 'manual'} = input
 need(source === 'manual' || source === 'referral', 'Choose manual or referral as the source')
 return {
  id: crypto.randomUUID(), version: 1, ...prospect(input),
  source, referred_by: source === 'referral' ? text(input.referred_by, 'Referring client', 200) : '',
  estimator_id: null, stage: 'new', next_action: '', created_by: stamp(actor),
 }
}

export function planLead(lead: Lead, input: Input, manager: boolean): Lead {
 const {stage = lead.stage, next_action = lead.next_action} = input
 need(leadStages.includes(stage as LeadStage), 'Choose a lead stage')
 if (!manager) {
  need(input.estimator_id === undefined, 'Only managers assign estimators', 403, 'forbidden')
  need(stage === lead.stage || stage !== 'won' && lead.stage !== 'won', 'Only managers change a won lead', 403, 'forbidden')
 }
 const contact = manager ? prospect({...lead, ...input}) : {}
 return {...lead, ...contact, stage: stage as LeadStage, next_action: text(next_action, 'Next action', 500, true)}
}
