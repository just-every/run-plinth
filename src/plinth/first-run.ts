import type { FirstRunContent } from '@runeditrun/rer/modules/first-run'
import { baseFirstRun, claimedWhen } from '../base/setup-state'
import type { ClientPortalProfile } from '../base/lobby'
import branding from '../branding.json'
import firstRun from '../first-run.json'
import { auditStatement, automation } from './audit'
import type { Company } from './company'
import { stamp } from './model'
import { timeZone } from './time-zone'
import { displayPhone, nanp, usAddressFromText } from './us-conventions'

export const firstRunContent = (firstRun as { content?: FirstRunContent }).content

export async function clientPortalProfile(db: D1Database): Promise<ClientPortalProfile | null> {
 const row = await db.prepare('SELECT data FROM pl_company_first_run WHERE id=1').first<{ data: string }>()
 return row ? JSON.parse(row.data) as ClientPortalProfile : null
}

// Provisioning company details confers no authority. The owner must still be
// claimed through native auth before the installer can open the workspace.
export const companyInstallationReady = claimedWhen(`
 SELECT 1 FROM pl_company_first_run WHERE id=1
 AND EXISTS (SELECT 1 FROM oa_bootstrap WHERE singleton=1)
 AND EXISTS (SELECT 1 FROM oa_operators WHERE role='owner' AND status='active')
`)
export const plinthClaimed = async (db: D1Database) => await baseFirstRun(db) || await companyInstallationReady(db)

const field = (content: FirstRunContent, key: string) => typeof content[key] === 'string' ? content[key].trim() : ''

export async function applyFirstRun({ DB: db }: { DB: D1Database }, content: FirstRunContent) {
 const installer = automation('first-run', 'Plinth installer')
 const phone = nanp(field(content, 'phone'))
 const company: Company = {
  version: 1, name: branding.name, currency: 'USD', time_zone: timeZone(content.timeZone),
  address: usAddressFromText(field(content, 'address')), phone: phone ?? '',
  phone_display: phone ? displayPhone(phone) : '', updated_by: stamp(installer),
 }
 const profile: ClientPortalProfile = {
  about: field(content, 'about'),
  services: Array.isArray(content.offers) ? content.offers.map(offer => field(offer, 'name')).filter(Boolean) : [],
  email: field(content, 'email'), phone: field(content, 'phone'), website: field(content, 'website'),
 }
 // D1 runs the batch atomically. Each audit statement immediately follows the
 // write it describes, so a concurrent setup or a pre-existing row is a no-op.
 await db.batch([
  db.prepare('INSERT INTO pl_company_first_run(id,data) VALUES(1,?) ON CONFLICT(id) DO NOTHING').bind(JSON.stringify(profile)),
  auditStatement(db, installer, { action: 'first-run.portal', subject_kind: 'client_portal', subject_id: '1' }, true),
  db.prepare('INSERT INTO pl_company(id,version,data) VALUES(1,?,?) ON CONFLICT(id) DO NOTHING').bind(company.version, JSON.stringify(company)),
  auditStatement(db, installer, { action: 'first-run.company', subject_kind: 'company', subject_id: '1', version_after: company.version }, true),
  db.prepare('UPDATE pl_clock SET version=version+1 WHERE id=1 AND changes()=1'),
 ])
}
