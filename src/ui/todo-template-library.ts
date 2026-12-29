import { useCallback, useEffect, useRef, useState } from 'react'
import type { Input } from '../plinth/model'
import type { TodoTemplate } from '../plinth/todo-model'
import { api } from './shared'

export function checklist(spec: Input) {
 return Array.isArray(spec.items) ? spec.items : []
}

export function titles(template: TodoTemplate) {
 return template.specs.map(spec => spec.title).join(', ')
}

function checklistWords(template: TodoTemplate): string[] {
 return template.specs.flatMap(checklist).map(item => String(item?.title ?? '')).filter(Boolean)
}

export function matches(template: TodoTemplate, term: string) {
 return [template.name, titles(template), ...checklistWords(template)].some(value => value.toLowerCase().includes(term))
}

/** The checklist words that tell this template from its namesakes: those matching the search, else the first few. */
export function checklistSummary(template: TodoTemplate, term: string) {
 const words = checklistWords(template)
 const found = term ? words.filter(word => word.toLowerCase().includes(term)) : []
 const shown = (found.length ? found : words).slice(0, 3)
 const more = words.length - shown.length
 return {text: shown.join('; ') + (more ? `; and ${more} more` : ''), words, more}
}

export type TemplateLibrary = {
 templates?: TodoTemplate[]; error: string; reads: number
 read: () => Promise<void>; saved: (template: TodoTemplate) => void
}
/** One reading of the saved templates for every list and picker on the page. A failed reading keeps the last list. */
export function useTemplateLibrary(enabled: boolean, version?: number): TemplateLibrary {
 const [templates, setTemplates] = useState<TodoTemplate[]>(), [error, setError] = useState(''), [reads, setReads] = useState(0)
 const latest = useRef(0)
 const read = useCallback(async () => {
  if (!enabled) return
  const turn = ++latest.current
  try {
   const result = await api('/todos/templates')
   if (!Array.isArray(result.templates)) throw new Error('Could not read the template list.')
   if (turn === latest.current) { setTemplates(result.templates); setError(''); setReads(n => n + 1) }
  } catch (cause) {
   if (turn === latest.current) setError((cause as Error).message)
  }
 }, [enabled])
 useEffect(() => { void read() }, [read, version])
 function saved(template: TodoTemplate) {
  // Show the confirmed save now; the reading that follows also brings what other screens saved.
  setTemplates(current => current && [template, ...current.filter(t => t.id !== template.id)])
  void read()
 }
 return {templates, error, reads, read, saved}
}
