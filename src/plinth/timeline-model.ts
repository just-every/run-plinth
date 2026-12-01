export const timelineLabels = { diary: 'Daily log', selection: 'Selection', invoice: 'Invoice' } as const
export type TimelineKind = keyof typeof timelineLabels

export interface TimelineReply {
 id: string
 author: string
 audience_role: 'builder' | 'client'
 created_at: string
 body: string
}

export interface TimelineEntry {
 kind: TimelineKind
 id: string
 date: string
 title: string
 summary: string
 replies: TimelineReply[]
}

export function searchTimeline(entries: TimelineEntry[], query: string) {
 const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
 if (!words.length) return entries
 return entries.filter(entry => {
  const content = [timelineLabels[entry.kind], entry.title, entry.date, entry.summary,
   ...entry.replies.flatMap(reply => [reply.author, reply.body])].join(' ').toLowerCase()
  return words.every(word => content.includes(word))
 })
}
