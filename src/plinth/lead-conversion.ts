import { company } from './company'
import { createCustomer } from './customer-model'
import { customerWrites, getCustomer } from './customers'
import { applyCustomerLink } from './job-customers'
import type { Lead } from './lead-model'
import { emptyJob, need, text, type Actor, type Input } from './model'

export async function contactMatches(db: D1Database, email: string) {
 const {results} = await db.prepare(`
  SELECT c.id AS customer_id, json_extract(c.data,'$.name') AS customer_name,
   json_extract(contact.value,'$.id') AS contact_id, json_extract(contact.value,'$.name') AS contact_name,
   json_extract(c.data,'$.properties') AS properties
  FROM pl_customers c, json_each(c.data,'$.contacts') contact
  WHERE lower(json_extract(contact.value,'$.email')) = ?
  ORDER BY customer_name, contact_name, customer_id, contact_id
 `).bind(email).all<{customer_id:string; customer_name:string; contact_id:string; contact_name:string; properties:string}>()
 return results.map(({properties, ...match}) => ({
  ...match,
  properties: (JSON.parse(properties) as {id:string; label:string; address:string}[])
   .map(({id, label, address}) => ({id, label, address})),
 }))
}

export async function prepareLeadJob(db: D1Database, actor: Actor, lead: Lead, input: Input) {
 const matches = await contactMatches(db, lead.contact_email)
 const writes: D1PreparedStatement[] = []
 let customer, propertyId, contactId
 if (matches.length) {
  const match = matches.find(row => row.customer_id === input.customer_id && row.contact_id === input.contact_id)
  need(match, 'Review and select a matching customer contact before converting', 409, 'contact_match')
  customer = await getCustomer(db, match.customer_id)
  propertyId = text(input.property_id, 'Property', 100)
  contactId = match.contact_id
 } else {
  need(!input.customer_id && !input.contact_id && !input.property_id, 'The selected contact no longer matches this lead', 409, 'contact_match')
  need(!actor.permissions || actor.permissions.matrix.company.create, 'Customer creation access required', 403, 'forbidden')
  customer = createCustomer({
   name: lead.contact_name, kind: 'person',
   contacts: [{name: lead.contact_name, email: lead.contact_email}],
   properties: [{label: 'Project site', address: text(lead.address, 'Site address', 500)}],
  }, actor)
  propertyId = customer.properties[0].id
  contactId = customer.contacts[0].id
  writes.push(...customerWrites(db, customer))
 }
 const job = emptyJob({name: lead.name, client_email: lead.contact_email}, actor, (await company(db))?.time_zone)
 applyCustomerLink(job, actor, customer, {property_id: propertyId, client_contact_ids: [contactId]})
 return {job, writes}
}
