import type { Job } from '../plinth/model'
import type { ScheduleActual } from '../plinth/schedule-baseline-model'
import { jobZone, scheduleInstant } from './schedule-views'

export function installedQuantity(actual: ScheduleActual) {
  const item = actual.installed
  return item ? `${item.quantity} ${item.unit}${item.cost_code ? ' · ' + item.cost_code : ''}` : 'Quantity not recorded'
}

/** Only the last appended observation for each task is current. A correction can
 * describe earlier work, so compare the recording time separately from work dates. */
export function ActualWorkHistory({ job }: { job: Job }) {
  const actuals = job.schedule_actuals ?? [], zone = jobZone(job)
  const current = new Map(actuals.map(row => [row.task_id, row]))
  const tasks = new Map(job.schedules.map(task => [task.id, task]))
  const change = job.variations.filter(v => v.status === 'approved' && v.approved_by)
    .sort((a, b) => Date.parse(b.approved_by!.at) - Date.parse(a.approved_by!.at))[0]
  const decision = change?.approved_by?.at
  return <details className="side-section"><summary>Actual work evidence history</summary>
    {!actuals.length ? <p>No actual work evidence recorded.</p> : <>
      <p>{current.size} {current.size === 1 ? 'task' : 'tasks'} with evidence · {actuals.length} {actuals.length === 1 ? 'record' : 'records'}. Use the current quantity for each task. Superseded counts do not add to it.</p>
      {decision && <p className="job-reference">Latest approved change on file · {change.description} · {scheduleInstant(decision, zone)}. Compare when evidence was recorded with when work took place.</p>}
      <ol className="rows">{[...actuals].reverse().map(actual => {
        const task = tasks.get(actual.task_id), latest = current.get(actual.task_id)!
        const difference = decision ? Date.parse(actual.recorded_by.at) - Date.parse(decision) : undefined
        return <li className="row" key={actual.id}><div className="row-main">
          <strong>{task?.description ?? actual.task_id}{task?.status === 'cancelled' && ' · Cancelled task'}</strong>
          <span>{latest === actual ? 'Current evidence' : 'Superseded evidence'} · {installedQuantity(actual)}</span>
          <span>Started {scheduleInstant(actual.actual_start, zone)} · {actual.actual_finish ? 'Finished ' + scheduleInstant(actual.actual_finish, zone) : 'No finish recorded'}</span>
          <span>{actual.evidence}</span>
          {actual.reason && <span>Correction or update: {actual.reason}</span>}
          <span className="muted">Recorded by {actual.recorded_by.name} · {scheduleInstant(actual.recorded_by.at, zone)}
            {difference !== undefined && <> · {difference < 0 ? 'Before' : difference > 0 ? 'After' : 'At'} the recorded change decision</>}</span>
          <span className="muted">Evidence reference: {actual.id}{latest !== actual && <> · Current record {latest.id}</>}{actual.supersedes && <> · Supersedes evidence record {actual.supersedes}</>}</span>
        </div></li>
      })}</ol>
    </>}
  </details>
}
