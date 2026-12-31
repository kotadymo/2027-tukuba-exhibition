export const canReview = (job) =>
  ['completed', 'completed_with_errors'].includes(job?.status)
export const isFinished = (job) =>
  canReview(job) || ['cancelled', 'failed', 'interrupted'].includes(job?.status)
export function classTotals(data, group, now) {
  const tasks = new Map(
    data.tasks
      .filter(
        (t) =>
          t.group === group &&
          t.state === 'open' &&
          data.materials.find((m) => m.id === t.items[0])?.purpose === 'learn',
      )
      .map((t) => [t.id, t]),
  )
  const rows = data.works.filter((w) => tasks.has(w.task))
  const done = rows.filter((w) => w.completed).length
  const late = rows.filter(
    (w) => !w.completed && Date.parse(tasks.get(w.task).due) < now,
  )
  return {
    rate: rows.length ? Math.round((done * 100) / rows.length) + '%' : '—',
    pending: rows.length - done,
    overdue: new Set(late.map((w) => w.learner)).size,
    task: late[0]?.task,
  }
}
