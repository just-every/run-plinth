import { useEffect, useState } from 'react'
import type { TradeScheduleNotice } from '../plinth/trade-confirmations'
import { api, dateTime, Field, Form, ReadState } from './shared'
import { Page } from './shell'

interface Invitation {
  id: string
  expected_version: number
  job_name: string
  address: string
  start: string
  end: string
  current: boolean
  at_risk: boolean
  task: { description: string; trade: string; status: string; travel_minutes: number }
  responses: { kind: string; start: string; end: string; reason: string; by: { name: string; at: string } }[]
}
interface Inbox {
  invitations: Invitation[]
  notices: TradeScheduleNotice[]
}

export function TradeInbox() {
  const [inbox, setInbox] = useState<Inbox>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  async function refresh() {
    setError('')
    try {
      setInbox(await api('/trade-confirmations'))
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  return <Page title="Trade inbox" lead="Review published schedule changes and respond to trade invitations.">
    <ReadState label="Loading Trade inbox" error={error} retry={refresh} loading={loading}/>
    {inbox && !error && !inbox.invitations.length && !inbox.notices.length && <p>No trade invitations or schedule changes for this account.</p>}
    {!error && inbox?.notices.map(notice => <section className="card" key={notice.id}>
      <h2>{notice.after ? 'Schedule moved' : 'Schedule cancelled'} · {notice.description}</h2>
      <p>{notice.job_name} · {notice.address} · {notice.trade}</p>
      <p>Revision {notice.revision} · Published {dateTime(notice.published_at)}</p>
      <p><strong>Previous dates</strong> {dateTime(notice.before.start)} – {dateTime(notice.before.end)}</p>
      <p><strong>New dates</strong> {notice.after ? <>{dateTime(notice.after.start)} – {dateTime(notice.after.end)}</> : 'Cancelled'}</p>
      {notice.acknowledged_at && <p className="notice">Acknowledged {dateTime(notice.acknowledged_at)}</p>}
      {!notice.current && <p className="muted">Superseded by a later schedule change.</p>}
      {notice.current && !notice.acknowledged_at && <>
        <p className="notice">Acknowledgment required</p>
        {notice.after && <p>A separate invitation is required to confirm attendance at the new dates.</p>}
        <Form submit="Acknowledge schedule change" action={async form => {
          await api(`/trade-confirmations/notices/${notice.id}/acknowledge`, {
            revision: notice.revision, acknowledge: form.get('acknowledge') === 'on',
          })
          await refresh()
        }}>
          <label><input name="acknowledge" type="checkbox" required/> I have reviewed this schedule change.</label>
        </Form>
      </>}
    </section>)}
    {!error && inbox?.invitations.map(invitation => <section className="card" key={invitation.id}>
      <h2>{invitation.task.description}</h2>
      <p>{invitation.job_name} · {invitation.address} · {invitation.task.trade}</p>
      <p>Invited dates {dateTime(invitation.start)} – {dateTime(invitation.end)} · Travel buffer {invitation.task.travel_minutes} elapsed minutes</p>
      <p className="notice">{invitation.task.status === 'cancelled' ? 'Booking cancelled' : !invitation.current ? 'Booking changed. Ask the builder for a new invitation.' : invitation.at_risk ? 'At risk. Awaiting a current feasible confirmation.' : 'Exact dates explicitly confirmed'}</p>
      {invitation.current && invitation.at_risk && <>
        <Form submit="Confirm these exact dates" action={async form => {
          await api(`/trade-confirmations/${invitation.id}/confirm`, {
            expected_version: invitation.expected_version, confirm: form.get('confirm') === 'on', reason: form.get('reason'),
          })
          await refresh()
        }}>
          <Field label="Confirmation statement" name="reason"/>
          <label><input name="confirm" type="checkbox" required/> I explicitly confirm these exact invited dates.</label>
        </Form>
        <Form submit="Propose alternative dates" action={async form => {
          await api(`/trade-confirmations/${invitation.id}/alternative`, {
            expected_version: invitation.expected_version,
            start: new Date(String(form.get('start'))).toISOString(),
            end: new Date(String(form.get('end'))).toISOString(),
            reason: form.get('reason'),
          })
          await refresh()
        }}>
          <Field label="Alternative starts (your local time)" name="start" type="datetime-local"/>
          <Field label="Alternative ends (your local time)" name="end" type="datetime-local"/>
          <Field label="Alternative reason" name="reason"/>
        </Form>
      </>}
      {invitation.responses.map((response, index) => <p key={index}>
        {response.kind === 'confirm' ? 'Confirmed' : 'Alternative proposed, not booked'} · {dateTime(response.start)} – {dateTime(response.end)} · {response.reason}
        <br/>{response.by.name} · {dateTime(response.by.at)}
      </p>)}
    </section>)}
  </Page>
}
