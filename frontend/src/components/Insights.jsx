import Discussion from './Discussion.jsx'
import { useState, useEffect } from 'react'
import { Snapshot } from './StudyPage.jsx'

import { metrics, ratio, correct } from './studyMetrics.js'
export function ClassSummary({ data, read, group, choose, selectTask }) {
  const [count, setCount] = useState(null)
  useEffect(() => {
    let live = true
    read('/teacher/candidates?grouped=true')
      .then((p) => {
        if (live) setCount(p.groups)
      })
      .catch(() => {
        if (live) setCount(null)
      })
    return () => {
      live = false
    }
  }, [data, read])
  const tasks = data.tasks
    .filter(
      (t) =>
        t.group === group &&
        data.materials.find((m) => m.id === t.items[0])?.purpose === 'learn',
    )
    .sort((a, b) => Date.parse(b.assigned) - Date.parse(a.assigned))
  const ids = new Set(tasks.map((t) => t.id))
  const rows = data.works.filter((w) => ids.has(w.task))
  const users = data.roster.filter((u) => u.group === group)
  const due = tasks
    .filter((t) => Date.parse(t.due) < Date.now())
    .sort((a, b) => Date.parse(b.due) - Date.parse(a.due))
  const support = users
    .map((u) => {
      const mine = new Map(
        rows.filter((w) => w.learner === u.id).map((w) => [w.task, w]),
      )
      const overdue = due.filter(
        (t) => mine.has(t.id) && !mine.get(t.id).completed,
      )
      const recent = due.filter((t) => mine.has(t.id))
      const repeated =
        recent.length >= 2 &&
        recent.slice(0, 2).every((t) => !mine.get(t.id).completed)
      return { u, overdue, repeated }
    })
    .filter((r) => r.overdue.length)
  const answers = rows.flatMap((w) =>
    w.answers.filter((a) => !a.review && a.choice != null),
  )
  return (
    <details open>
      <summary>クラス概況（学習用課題）</summary>
      <select
        aria-label="対象クラス"
        value={group}
        onChange={(e) => choose(e.target.value)}
      >
        {[...new Set(data.roster.map((u) => u.group))].map((g) => (
          <option key={g}>{g}</option>
        ))}
      </select>
      <p>
        完了率 {ratio(rows, (w) => w.completed)}　期限到来の直近2回を連続未提出{' '}
        {support.filter((r) => r.repeated).length}人　未確認教材（全体）
        {count ?? '—'}場面
      </p>
      <div className="bars">
        {tasks.slice(0, 5).map((t) => {
          const list = rows.filter((w) => w.task === t.id)
          return (
            <div key={t.id}>
              <button onClick={() => selectTask(t.id)}>{t.title}</button>
              <progress
                aria-label={t.title}
                max={list.length || 1}
                value={list.filter((w) => w.completed).length}
              />
              {ratio(list, (w) => w.completed)}
            </div>
          )
        })}
      </div>
      <details>
        <summary>期限超過の生徒 {support.length}人</summary>
        {support.map(({ u, overdue, repeated }) => (
          <div key={u.id}>
            {u.name}　{repeated ? '連続未提出' : ''}
            {overdue.map((t) => (
              <button key={t.id} onClick={() => selectTask(t.id)}>
                {t.title}
              </button>
            ))}
          </div>
        ))}
      </details>
      <details>
        <summary>危険理由別の正答率</summary>
        {[...new Set(answers.map((a) => a.reason))].map((id) => (
          <p key={id}>
            #{id} {data.materials.find((m) => m.reason === id)?.label}　
            {ratio(
              answers.filter((a) => a.reason === id),
              correct,
            )}
          </p>
        ))}
      </details>
    </details>
  )
}

function MapPanel({ m, read, answers, title }) {
  const [kind, setKind] = useState('first')
  const taps = answers.flatMap((a) =>
    kind === 'miss'
      ? a.taps.filter((t) => !t.hit)
      : kind === 'first'
        ? a.taps.slice(0, 1)
        : a.taps,
  )
  return (
    <article>
      <strong>
        {title}　{taps.length}点
      </strong>
      <select
        aria-label={title + 'の表示'}
        value={kind}
        onChange={(e) => setKind(e.target.value)}
      >
        <option value="first">初回タップ</option>
        <option value="miss">誤タップ</option>
        <option value="all">全タップ</option>
      </select>
      <Snapshot
        read={read}
        path={'/teacher/image/' + m.id}
        boxes={m.boxes}
        heat={taps}
      />
      {!taps.length && <small>該当するタップなし</small>}
    </article>
  )
}

export function Quality({
  data,
  read,
  openMaterial,
  initialGroup,
  projection,
}) {
  const [group, setGroup] = useState(initialGroup || '')
  const [selected, setSelected] = useState(null)
  const [cutoff, setCutoff] = useState(50)
  const [minimum, setMinimum] = useState(5)
  const tasks = new Set(
    data.tasks
      .filter((t) => (group ? t.group === group : !t.simulated))
      .map((t) => t.id),
  )
  const works = data.works.filter((w) => tasks.has(w.task))
  const workIds = new Set(works.map((w) => w.id))
  const answers = works.flatMap((w) => w.answers)
  const notes = data.notes.filter((n) => n.item && workIds.has(n.work))
  const byItem = new Map()
  for (const a of answers) {
    if (!byItem.has(a.item)) byItem.set(a.item, [])
    byItem.get(a.item).push(a)
  }
  const reportCounts = new Map()
  for (const n of notes)
    reportCounts.set(n.item, (reportCounts.get(n.item) || 0) + 1)
  const items = data.materials
    .filter((m) => byItem.has(m.id) || reportCounts.has(m.id))
    .map((m) => {
      const rows = byItem.get(m.id) || []
      return {
        m,
        rows,
        ...metrics(rows, minimum, cutoff),
        reports: reportCounts.get(m.id) || 0,
      }
    })
    .sort((a, b) => Number(b.flag) - Number(a.flag))
  const current = items.find((v) => v.m.id === selected) || items[0]
  if (projection)
    return (
      <section>
        <h3>授業で使う教材を選ぶ</h3>
        <label>
          クラス　
          <select
            aria-label="投影クラス"
            value={group}
            onChange={(e) => {
              setGroup(e.target.value)
              setSelected(null)
            }}
          >
            {[...new Set(data.roster.map((u) => u.group))].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        {!current ? (
          <p>
            回答のある教材がありません。生徒が回答すると、授業で投影できます。
          </p>
        ) : (
          <>
            <label>
              教材　
              <select
                aria-label="投影教材"
                value={current.m.id}
                onChange={(e) => setSelected(+e.target.value)}
              >
                {items.map(({ m }) => (
                  <option key={m.id} value={m.id}>
                    #{m.id} 第{m.revision}版　{m.label}
                  </option>
                ))}
              </select>
            </label>
            <p>
              問題画像 → 初回位置 → ヒートマップ → 正解領域 → 理由・解説 →
              ほかの危険
            </p>
            <p>
              投影画面を開いてから共有し、共有を止めてから終了してください。
            </p>
            <Discussion
              projection
              key={group + '-' + current.m.id}
              current={current}
              read={read}
              notes={notes}
            />
            <Snapshot
              key={current.m.id}
              path={'/teacher/image/' + current.m.id}
              read={read}
            />
          </>
        )}
      </section>
    )
  return (
    <section>
      <h3>教材別の回答とタップ位置</h3>
      <select
        aria-label="品質集計クラス"
        value={group}
        onChange={(e) => setGroup(e.target.value)}
      >
        <option value="">全クラス（模擬を除く）</option>
        {[...new Set(data.roster.map((u) => u.group))].map((g) => (
          <option key={g}>{g}</option>
        ))}
      </select>
      <details>
        <summary>要確認の判定条件</summary>
        <p>
          初回または理由が{' '}
          <select
            value={minimum}
            aria-label="最低回答数"
            onChange={(e) => setMinimum(+e.target.value)}
          >
            {[1, 5, 10, 20].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>{' '}
          件以上で正答率{' '}
          <select
            value={cutoff}
            aria-label="要確認の閾値"
            onChange={(e) => setCutoff(+e.target.value)}
          >
            {[30, 40, 50, 60, 70, 80].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>{' '}
          % 未満を「要確認」とします。教材の不備を示す判定ではありません。
        </p>
      </details>
      {!current ? (
        <p>対象の回答はありません。</p>
      ) : (
        <>
          <div className="scroll" tabIndex={0} aria-label="教材の指標">
            <table>
              <thead>
                <tr>
                  {[
                    '教材・版',
                    '初回正答',
                    '理由正答',
                    '平均誤タップ',
                    '回答時間中央値',
                    '報告',
                    '復習理由正答',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.m.id}>
                    <td>
                      <button
                        className={r === current ? 'go' : ''}
                        onClick={() => setSelected(r.m.id)}
                      >
                        #{r.m.id} 第{r.m.revision}版
                      </button>
                      {r.flag && <strong className="attention">要確認</strong>}
                    </td>
                    <td>{r.first}</td>
                    <td>{r.reason}</td>
                    <td>{r.misses}</td>
                    <td>{r.median}</td>
                    <td>{r.reports}</td>
                    <td>{r.review}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            括弧は回答数。平均誤タップはタップ済み試行あたり。回答時間は理由回答までの中断を除いた秒数。復習は実際に表示された教材で集計します。
          </small>
          <h3>
            教材 #{current.m.id}　{current.m.label}
          </h3>
          <Discussion
            key={group + '-' + current.m.id}
            current={current}
            notes={notes}
            read={read}
          />
          <button onClick={() => openMaterial(current.m.root)}>
            教材と改訂履歴を見る
          </button>
          <p>
            黄 →
            赤の順にタップが集中しています。緑枠は正解領域です。密度は画像ごとに相対表示し、同じ教材の本課題と復習を比較します。回答者は同一とは限りません。
          </p>
          <div className="comparisons">
            {[false, true].map((review) => (
              <MapPanel
                key={current.m.id + String(review)}
                m={current.m}
                read={read}
                answers={current.rows.filter((a) => a.review === review)}
                title={review ? '復習' : '本課題'}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
