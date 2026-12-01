import type { Job } from './model'
import { currentQualification, type Vendor } from './vendor-model'

/** A bid invitation grants no awarded-company access. */
export async function awardedCompanyScopes(db: D1Database, job: Job, email: string) {
 const result: { scope: NonNullable<Job['subcontracts']>[number]; vendor: Vendor }[] = []
 for (const scope of job.subcontracts ?? []) {
  if (scope.status === 'cancelled' || !scope.contact_ids.length) continue
  const row = await db.prepare('SELECT data FROM pl_vendors WHERE id=?').bind(scope.vendor_id).first<{data:string}>()
  if (!row) continue
  const vendor = JSON.parse(row.data) as Vendor
  if (vendor.kind === 'subcontractor' && currentQualification(vendor, scope.trade)?.status === 'qualified' &&
      vendor.contacts.some(c => scope.contact_ids.includes(c.id) && c.email.toLowerCase() === email.toLowerCase())) {
   result.push({scope, vendor})
  }
 }
 return result
}
