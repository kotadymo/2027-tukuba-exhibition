const percent = (hits, n) =>
  n ? Math.round((100 * hits) / n) + '%（' + n + '件）' : '—'
export const ratio = (rows, test) =>
  percent(rows.filter(test).length, rows.length)
export const correct = (a) => a.choice === a.correct
const first = (a) => a.taps[0].hit
export function metrics(answers, minimum = 5, cutoff = 50) {
  const main = answers.filter((a) => !a.review)
  const taps = main.filter((a) => a.taps.length)
  const reasons = main.filter((a) => a.choice != null)
  const reviews = answers.filter((a) => a.review && a.choice != null)
  const times = reasons
    .map((a) => a.seconds)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const n = times.length
  const low = (rows, test) =>
    rows.length >= minimum &&
    rows.filter(test).length * 100 < cutoff * rows.length
  return {
    first: ratio(taps, first),
    reason: ratio(reasons, correct),
    review: ratio(reviews, correct),
    misses: taps.length
      ? (
          taps.reduce((s, a) => s + a.taps.filter((t) => !t.hit).length, 0) /
          taps.length
        ).toFixed(2)
      : '—',
    median: n
      ? (
          (times[Math.floor(n / 2)] + times[Math.floor((n - 1) / 2)]) /
          2
        ).toFixed(1) + '秒'
      : '—',
    flag: low(taps, first) || low(reasons, correct),
  }
}

export function quadrants(rows) {
  const cells = [0, 0, 0, 0]
  let highErrors = 0,
    total = 0
  for (const row of rows) {
    if (row.review || row.choice == null || !row.taps.length) continue
    cells[(first(row) ? 0 : 2) + (correct(row) ? 0 : 1)]++
    if (!correct(row) && row.confidence === 'high') highErrors++
    total++
  }
  return { cells, total, highErrors }
}
