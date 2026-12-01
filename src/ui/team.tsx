import { useEffect, useState } from 'react'
import type { Job } from '../plinth/model'
import type { Preset } from '../plinth/role-model'
import { api, cents, Field, Form, money } from './shared'
import { CustomRoles } from './roles'

type Member = { id: string; email: string; name: string; status: string; role: string; role_name?: string; role_id?: string; version?: number; job_ids?: string[]; po_limit_cents?: number }
type CustomRole = { id: string; name: string; copy_of: Preset }
/** ROLE-001 and ROLE-002: the owner narrows an administrator to a preset for chosen jobs (project manager with a PO approval limit, estimator, superintendent or crew), or back. */
const presets: Record<string, string> = { project_manager: 'Project manager', estimator: 'Estimator', superintendent: 'Superintendent', crew: 'Crew', bookkeeper: 'Bookkeeper', reader: 'Reader' }
function assignment(form: FormData) {
  const choice = String(form.get('role'))
  const role = choice.startsWith('custom:') ? { role: 'custom', role_id: choice.slice(7) } : { role: choice }
  return { ...role, job_ids: form.getAll('jobs'), po_limit_cents: cents(form.get('limit') || '0') }
}
function AssignmentFields({ jobs, custom, allowAdmin = false }: { jobs: Job[]; custom: CustomRole[]; allowAdmin?: boolean }) {
  return <>
    <label>Role<select name="role">{Object.entries(presets).map(([value, label]) => <option key={value} value={value}>{label}</option>)}{allowAdmin && <option value="admin">Administrator</option>}{custom.filter(r => allowAdmin || r.copy_of !== 'administrator').map(r => <option key={r.id} value={`custom:${r.id}`}>{r.name} (custom)</option>)}</select></label>
    <label>Assigned jobs<select name="jobs" multiple>{jobs.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
    <label>PO approval limit (USD, project managers only)<input name="limit" inputMode="decimal" /></label>
  </>
}
export function TeamRoles({ jobs }: { jobs: Job[] }) {
  const [team, setTeam] = useState<Member[]>([]), [custom, setCustom] = useState<CustomRole[]>([])
  const load = () => api('/team').then(r => setTeam(r.team)).catch(() => setTeam([]))
  const loadRoles = () => api('/roles').then(r => setCustom(r.roles)).catch(() => setCustom([]))
  useEffect(() => { load(); loadRoles() }, [])
  const staff = team.filter(m => m.role !== 'owner' && m.status === 'active')
  return <><section className="card narrow" aria-labelledby="team-title"><h2 id="team-title">Roles and job assignments</h2>
    <details><summary>Invite staff to assigned jobs</summary>
      <p>Choose their role and jobs before sending the invitation. An empty job selection gives them access to zero jobs.</p>
      <Form submit="Send scoped invitation" action={async f => { await api('/team/invite', { email: f.get('email'), displayName: f.get('name'), ...assignment(f) }); await load() }}>
        <div className="fields"><Field label="Full name" name="name" /><Field label="Email" name="email" type="email" /><AssignmentFields jobs={jobs} custom={custom} /></div>
      </Form>
    </details>
    <ul className="rows">{team.map(m => <li className="row" key={m.id}><div className="row-main"><strong>{m.name || m.email}</strong><span>{m.role === 'project_manager' ? `Project manager · ${(m.job_ids ?? []).length} job(s) · PO limit ${money(m.po_limit_cents)}` : m.role === 'custom' ? `${m.role_name ?? 'Custom role'} · custom role${m.job_ids?.length ? ` · ${m.job_ids.length} job(s)` : ''}` : presets[m.role] ? `${presets[m.role]} · ${(m.job_ids ?? []).length} job(s)` : m.role === 'owner' ? 'Owner' : 'Administrator'}{m.status === 'invited' && ' · Invitation pending'}</span></div></li>)}</ul>
    {staff.length > 0 && <Form submit="Save role" action={async f => { const m = staff.find(x => x.id === f.get('person'))!; await api(`/team/${m.id}`, { expected_version: m.version ?? 0, ...assignment(f) }, 'PUT'); await load() }}>
      <div className="fields"><label>Person<select name="person">{staff.map(m => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}</select></label>
        <AssignmentFields jobs={jobs} custom={custom} allowAdmin /></div>
    </Form>}
  </section><CustomRoles onChange={loadRoles} /></>
}
