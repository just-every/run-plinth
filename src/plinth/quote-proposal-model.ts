import type { BudgetRevision } from './budget-model'
import type { Currency, Stamp } from './model'

export interface ProposalDocument {
 format: 'plinth-fixed-price-proposal-v1'
 company: string
 job_name: string
 address: string
 quote_id: string
 revision: number
 currency: Currency
 total_cents: number
 lines: { description: string; quantity: number | string; unit?: string; total_cents: number }[]
 notes: string
 inclusions: string[]
 exclusions: string[]
 expires_at: string
 presented_by: Stamp
 signers: { id: string; name: string }[]
 consent: string
}

export interface QuoteProposal {
 id: string
 document: ProposalDocument
 digest: string
 signatures: { signed_by: Stamp; document_digest: string; consent: string }[]
 decision?: { kind: 'declined' | 'revision requested'; by: Stamp; reason: string }
 signed_at?: string
 plan: Pick<BudgetRevision, 'allowances' | 'commitment_plan'> & {
  schedule: Extract<BudgetRevision['schedule'], { kind: 'none' }>
 }
 signer_versions: { id: string; version: number }[]
}

export type ProposalStatus = 'presented' | 'expired' | 'superseded' | 'signed' | 'declined' | 'revision requested'
export type ProposalView = Omit<QuoteProposal, 'plan' | 'signer_versions'> & { status: ProposalStatus }
