import { need, type Actor, type Input } from './model'
import { transaction } from './store'

export type Language = 'en' | 'es'

export async function personLanguage(db: D1Database, actor: Actor, method: string, readBody: () => Promise<Input>) {
 need(actor.session_id && actor.role !== 'agent', 'A signed-in person is required', 403, 'human_required')
 if (method === 'GET') {
  const row = await db.prepare('SELECT language FROM pl_person_language WHERE operator_id=?').bind(actor.id).first<{ language: Language }>()
  return { language: row?.language ?? null }
 }
 need(method === 'POST', 'Method not allowed', 405, 'method_not_allowed')
 const { language } = await readBody()
 need(language === 'en' || language === 'es', 'Choose English or Spanish')
 await transaction(db, actor, null, [
  db.prepare('INSERT INTO pl_person_language(operator_id,language) VALUES(?,?) ON CONFLICT(operator_id) DO UPDATE SET language=excluded.language').bind(actor.id, language),
 ])
 return { language }
}
