import type { Stamp } from './model'
import type { ComplianceCheck } from './compliance'

export interface PaymentBill {
 id: string
 reference: string
 due_on: string
 amount_cents: number
 posted_by?: Stamp
}

export interface PaymentAllocation {
 bill_id: string
 cost_code: string
 amount_cents: number
}

export interface SupplierPaymentInstruction {
 format: 'plinth-supplier-payment-v1'
 id: string
 job_id: string
 subcontract_id: string
 draw_id: string
 vendor_id: string
 payee: string
 currency: 'USD'
 amount_cents: number
 bills: PaymentBill[]
 credits: PaymentBill[]
 retained_cents: number
 allocations: PaymentAllocation[]
 compliance: ComplianceCheck
 waiver_ids: string[]
 released_by: Stamp
 instructions: string
}

export interface SupplierPaymentHandoff {
 instruction: SupplierPaymentInstruction
 settlement?: {
  amount_cents: number
  settled_on: string
  reference: string
  recorded_by: Stamp
  posting_period: string
  adjustment_reference?: string
 }
}
