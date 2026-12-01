type Line = { text: string; confidence: number }
type Suggestion = { value: string; confidence: number }
export type ReceiptSuggestions = Partial<Record<'vendor' | 'date' | 'total' | 'tax', Suggestion>>

function unique(candidates: Suggestion[]) {
 if (new Set(candidates.map(item => item.value)).size !== 1) return undefined
 return candidates.sort((a, b) => b.confidence - a.confidence)[0]
}

function moneySuggestion(lines: Line[], label: RegExp) {
 const candidates = lines.flatMap(({ text, confidence }) => {
  const name = label.exec(text)
  if (!name) return []
  const value = /^[\s:]*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})\s*$/.exec(text.slice(name[0].length))
  return value ? [{ value: value[1]!.replaceAll(',', '') + '.' + value[2], confidence }] : []
 })
 return unique(candidates)
}

function dateSuggestions({ text, confidence }: Line) {
 return [...text.matchAll(/\b(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2}))\b/g)].flatMap(match => {
  const year = match[1] ?? (match[6]!.length === 2 ? '20' + match[6] : match[6]!)
  const month = (match[2] ?? match[4]!).padStart(2, '0'), day = (match[3] ?? match[5]!).padStart(2, '0')
  const value = [year, month, day].join('-'), date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? [{ value, confidence }] : []
 })
}

/** Leave competing totals and dates blank for the preparer to read from the original. */
export function suggestReceipt(lines: Line[]): ReceiptSuggestions {
 const vendor = lines.slice(0, 4).find(line => line.text.length <= 200 && /[A-Za-z]/.test(line.text) &&
  !/^(?:receipt|invoice|date|time|thank you|welcome|\d)\b/i.test(line.text))
 return {
  vendor: vendor && { value: vendor.text, confidence: vendor.confidence },
  date: unique(lines.flatMap(dateSuggestions)),
  total: moneySuggestion(lines, /^(?:grand total|total(?: due)?|amount (?:paid|due))\b/i),
  tax: moneySuggestion(lines, /^(?:sales tax|tax)\b/i),
 }
}
