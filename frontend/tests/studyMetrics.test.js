import test from 'node:test'
import assert from 'node:assert/strict'
import { metrics, quadrants } from '../src/components/studyMetrics.js'
const correct = { taps: [{ hit: true }], correct: 1, choice: 1, seconds: 5 }
const wrong = {
  taps: [{ hit: false }, { hit: true }],
  correct: 1,
  choice: 0,
  seconds: 15,
}
test('review, unanswered and first attempts have separate denominators', () => {
  assert.deepEqual(
    metrics([
      correct,
      wrong,
      { ...wrong, review: true },
      { choice: null, taps: [], seconds: null },
    ]),
    {
      first: '50%（2件）',
      reason: '50%（2件）',
      review: '0%（1件）',
      misses: '0.50',
      median: '10.0秒',
      flag: false,
    },
  )
})
test('small samples and threshold equality do not raise a warning', () => {
  assert.equal(metrics([wrong]).flag, false)
  assert.equal(metrics([wrong, correct], 2, 50).flag, false)
  assert.equal(metrics([wrong, correct], 2, 60).flag, true)
  assert.equal(metrics([wrong, wrong, wrong, wrong, wrong]).flag, true)
  assert.equal(metrics([]).median, '—')
})

test('quadrants use the first tap and exclude reviews and provisional choices', () => {
  assert.deepEqual(
    quadrants([
      correct,
      { ...correct, choice: 0 },
      { ...wrong, choice: 1 },
      { ...wrong, confidence: 'high' },
      { ...wrong, confidence: 'high', review: true },
      { ...correct, choice: null, pending: 1 },
      { ...correct, taps: [] },
    ]),
    { cells: [1, 1, 1, 1], total: 4, highErrors: 1 },
  )
})
