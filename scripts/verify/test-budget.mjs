import budget from '../../test-budget.json' with { type: 'json' }

export default async function* reportBudget(events) {
  for await (const { type, data } of events) {
    if (type !== 'test:summary' || data.file !== undefined) continue

    const count = data.counts.tests
    yield `# Plinth test budget: ${count}/${budget.maximum}\n`
    if (count > budget.maximum) process.exitCode = 1
  }
}
