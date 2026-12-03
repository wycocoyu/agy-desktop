const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null)

export function dashboard() {
  return { context: { used: null, size: null }, last: null, totals: {}, turns: 0, settled: {} }
}

export function waterline(metrics, { used, size }) {
  metrics.context = { used: count(used), size: count(size) || null }
}

export function settle(metrics, turnId, raw, elapsedMs) {
  if (Object.hasOwn(metrics.settled, turnId)) return
  const fields = [
    'inputTokens',
    'outputTokens',
    'thoughtTokens',
    'cachedReadTokens',
    'cachedWriteTokens',
    'totalTokens'
  ]
  const turn = Object.fromEntries(fields.map((k) => [k, count(raw?.[k])]))
  const { inputTokens, cachedReadTokens, cachedWriteTokens, outputTokens } = turn
  const completeInput = [inputTokens, cachedReadTokens, cachedWriteTokens].every((n) => n !== null)
  const input = completeInput ? inputTokens + cachedReadTokens + cachedWriteTokens : null
  turn.cacheRatio = input && cachedWriteTokens === 0 ? cachedReadTokens / input : null
  turn.elapsedMs = elapsedMs
  turn.tokensPerSecond = outputTokens !== null && elapsedMs > 0 ? (outputTokens * 1000) / elapsedMs : null
  for (const key of fields) {
    const prev = metrics.turns ? metrics.totals[key] : 0
    metrics.totals[key] = prev === null || turn[key] === null ? null : prev + turn[key]
  }
  metrics.last = turn
  metrics.turns += 1
  metrics.settled[turnId] = true
}
