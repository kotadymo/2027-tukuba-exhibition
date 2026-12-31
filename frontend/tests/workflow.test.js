import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classTotals,
  canReview,
  isFinished,
} from '../src/components/workflow.js'

test('class home counts work separately from distinct overdue learners', () => {
  const tasks = ['open', 'open', 'paused', 'cancelled', 'open', 'open'].map(
    (state, id) => ({
      id,
      state,
      group: id === 4 ? 'B' : 'A',
      items: [id === 5 ? 2 : 1],
      due: '2025-01-01',
    }),
  )
  const works = tasks.map((t) => ({ learner: 1, task: t.id }))
  works.push({ learner: 2, task: 1, completed: '2024-12-31', status: 'active' })
  const data = {
    tasks,
    works,
    materials: [
      { id: 1, purpose: 'learn' },
      { id: 2, purpose: 'pre' },
    ],
  }
  assert.deepEqual(classTotals(data, 'A', Date.parse('2026-01-01')), {
    rate: '33%',
    pending: 2,
    overdue: 1,
    task: 0,
  })
  assert.equal(classTotals(data, 'A', Date.parse('2024-01-01')).overdue, 0)
  assert.equal(classTotals(data, 'empty', Date.now()).rate, '—')
})
test('video workflow distinguishes partial results, interrupted jobs and running jobs', () => {
  for (const status of ['pending', 'running'])
    assert.equal(isFinished({ status }), false)
  for (const status of ['completed', 'completed_with_errors'])
    assert.equal(canReview({ status }), true)
  for (const status of ['failed', 'interrupted', 'cancelled']) {
    assert.equal(isFinished({ status }), true)
    assert.equal(canReview({ status }), false)
  }
})
