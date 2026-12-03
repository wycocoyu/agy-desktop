// AG Pulse contributors and Antigravity Dashboard contributors, MIT. See THIRD_PARTY_NOTICES.md.
export function percent(fraction) {
  return typeof fraction === 'number' && Number.isFinite(fraction) ? `${(fraction * 100).toFixed(1)}%` : '—'
}
