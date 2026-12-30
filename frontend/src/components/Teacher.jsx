import { useState, useEffect } from 'react'
import { apiResourceUrl } from '../services/api.js'
import { Photo, Snapshot, date, states } from './StudyPage.jsx'

function Candidates({ read, send }) {
  const [page, setPage] = useState({ items: [] })
  const [before, setBefore] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    read('/teacher/candidates' + (before ? '?before=' + before : ''))
      .then((p) => {
        if (active) setPage(p)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [before, read])
  async function save(c, excluded) {
    if (
      await send('/teacher/candidates/' + c.id, { source: c.source, excluded })
    )
      setPage({ ...page, items: page.items.filter((m) => m.id !== c.id) })
  }
  return (
    <>
      <p>確認待ちの教材候補です。緑枠と理由を確認してください。{error}</p>
      <button onClick={() => setBefore(null)} disabled={!before}>
        先頭へ
      </button>
      <button onClick={() => setBefore(page.before)} disabled={!page.before}>
        次の20件
      </button>
      {!page.items.length && <p>この範囲に未確認の候補はありません。</p>}
      <div className="cards">
        {page.items.map((c) => (
          <section key={c.id}>
            <h3>候補 #{c.id}</h3>
            <Photo
              src={apiResourceUrl('/quiz/questions/' + c.id + '/image')}
              box={c.box}
            />
            <strong>{c.reason}</strong>
            <p>誤答　{c.wrong}</p>
            <p>{c.explanation}</p>
            <button className="go" onClick={() => save(c, '')}>
              承認
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                save(c, e.target.why.value)
              }}
            >
              <select name="why">
                {[
                  '誤検出',
                  '正解領域',
                  '危険理由',
                  '不鮮明',
                  '重複',
                  'その他',
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button>除外</button>
            </form>
          </section>
        ))}
      </div>
    </>
  )
}

function Assign({ data, send, read }) {
  const groups = [...new Set(data.roster.map((u) => u.group))]
  return (
    <>
      <section>
        <h3>クラスに生徒を追加</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const f = e.target
            if (
              await send('/teacher/roster', {
                group: f.classroom.value,
                names: f.names.value.trim().split(/[,、\s]+/),
              })
            )
              f.names.value = ''
          }}
        >
          <input name="classroom" required placeholder="クラス名" />
          <textarea
            name="names"
            required
            placeholder="匿名ID（空白区切り） S01 S02"
          />
          <button>登録</button>
        </form>
        <details>
          <summary>学習コード一覧（{data.roster.length}人）</summary>
          {data.roster.map((u) => (
            <p key={u.id}>
              {u.group} ／ {u.name}　<code>{u.code}</code>
            </p>
          ))}
        </details>
      </section>
      <section>
        <h3>新しい課題</h3>
        <p>異なる危険理由から1～3問を選択。配信時点のクラス全員が対象です。</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const f = e.target
            send('/teacher/tasks', {
              group: f.classroom.value,
              title: f.topic.value,
              due: new Date(f.due.value).toISOString(),
              items: new FormData(f).getAll('items').map(Number),
            })
          }}
        >
          <select required name="classroom">
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <input name="topic" required placeholder="課題名" />
          <label>
            期限
            <input type="datetime-local" name="due" required />
          </label>
          <div style={{ width: '100%' }}>
            {data.materials
              .filter((m) => !m.excluded)
              .map((m) => (
                <details key={m.id}>
                  <summary>
                    <label>
                      <input type="checkbox" name="items" value={m.id} />#{m.id}
                      　{m.label}
                    </label>
                  </summary>
                  <Preview read={read} material={m} />
                </details>
              ))}
          </div>
          <button className="go" disabled={!groups.length}>
            課題を配信
          </button>
        </form>
      </section>
    </>
  )
}

function Preview({ read, material: m }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)}>
        画像確認
      </button>
      {open && (
        <Snapshot read={read} path={'/teacher/image/' + m.id} box={m.box} />
      )}
    </>
  )
}

function rate(rows, test) {
  return rows.length
    ? Math.round((100 * rows.filter(test).length) / rows.length) +
        '%（' +
        rows.length +
        '件）'
    : '—'
}
const first = (a) => a.taps[0].hit
const correct = (a) => a.choice === a.correct
function Scores({ rows }) {
  return (
    <>
      <td>
        {rate(
          rows.filter((a) => a.taps.length),
          first,
        )}
      </td>
      <td>
        {rate(
          rows.filter((a) => a.choice !== null),
          correct,
        )}
      </td>
    </>
  )
}

function Overview({ data, send, read }) {
  const [taskId, setTask] = useState()
  const [limit, setLimit] = useState(2)
  const [hours, setHours] = useState(24)
  const [retry, setRetry] = useState(false)
  const task = data.tasks.find((t) => t.id === taskId) || data.tasks[0]
  if (!task)
    return <p>「教材確認」で承認後、「登録・配信」で課題を作成してください。</p>
  const roster = new Map(data.roster.map((u) => [u.id, u]))
  const works = data.works.filter((w) => w.task === task.id)
  const rows = works.flatMap((w) => w.answers.filter((a) => !a.review))
  const materials = data.materials.filter((m) => task.items.includes(m.id))
  function flags(w) {
    const reasons = {}
    for (const a of w.answers) {
      if (a.choice !== null && !correct(a))
        reasons[a.reason] = (reasons[a.reason] || 0) + 1
    }
    return [
      !w.completed && Date.parse(task.due) < Date.now() ? '期限超過' : '',
      w.status === 'paused' &&
      Date.now() - Date.parse(w.history.at(-1).at) >= hours * 3600000
        ? '中断長期化'
        : '',
      ...Object.entries(reasons)
        .filter(([, n]) => n >= limit)
        .map(([r]) => '理由 #' + r + ' 反復誤答'),
    ]
      .filter(Boolean)
      .join('・')
  }
  return (
    <>
      <select
        aria-label="課題"
        value={task.id}
        onChange={(e) => setTask(+e.target.value)}
      >
        {data.tasks.map((t) => (
          <option key={t.id} value={t.id}>
            #{t.id} {t.group} ／ {t.title}
          </option>
        ))}
      </select>
      <p>
        配信 {date(task.assigned)}　期限 {date(task.due)}
      </p>
      <section>
        <h3>
          完了率 {rate(works, (w) => w.completed)}　未開始{' '}
          {works.filter((w) => w.status === 'new').length}人
        </h3>
        <p>
          正答率の括弧内は回答数。復習は成績から除き、反復誤答の確認には含めます。
        </p>
        <label>
          同じ理由の誤答{' '}
          <input
            style={{ width: 90 }}
            type="number"
            min="1"
            value={limit}
            onChange={(e) => setLimit(Math.max(1, +e.target.value))}
          />{' '}
          回以上
        </label>
        <label>
          {' '}
          中断{' '}
          <input
            style={{ width: 90 }}
            type="number"
            min="0"
            value={hours}
            onChange={(e) => setHours(Math.max(0, +e.target.value))}
          />{' '}
          時間以上
        </label>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>生徒</th>
                <th>状態</th>
                <th>箇所初回</th>
                <th>理由</th>
                <th>確認候補</th>
              </tr>
            </thead>
            <tbody>
              {works.map((w) => (
                <tr key={w.id}>
                  <td>{roster.get(w.learner).name}</td>
                  <td>
                    {states[w.status]}
                    {w.completed && w.status !== 'done' ? '（復習）' : ''}
                  </td>
                  <Scores rows={w.answers.filter((a) => !a.review)} />
                  <td>{flags(w)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h3>危険理由別の正答率</h3>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>理由</th>
                <th>箇所初回</th>
                <th>理由</th>
              </tr>
            </thead>
            <tbody>
              {materials.map((m) => (
                <tr key={m.id}>
                  <td>
                    #{m.reason} {m.label}
                  </td>
                  <Scores rows={rows.filter((a) => a.item === m.id)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>タップ分布</h3>
        <label>
          <input
            type="checkbox"
            checked={retry}
            onChange={(e) => setRetry(e.target.checked)}
          />
          {retry ? '再試行のみ' : '初回のみ（チェックで再試行に切替）'}
        </label>
        <div className="cards">
          {materials.map((m) => {
            const points = rows
              .filter((a) => a.item === m.id)
              .flatMap((a) => (retry ? a.taps.slice(1) : a.taps.slice(0, 1)))
            return (
              <section key={m.id}>
                <strong>
                  教材 #{m.id}　{points.length} タップ
                </strong>
                <Snapshot
                  read={read}
                  path={'/teacher/image/' + m.id}
                  box={m.box}
                  points={points}
                />
              </section>
            )
          })}
        </div>
      </section>
      <h3>個別支援記録</h3>
      {works.map((w) => (
        <details key={w.id}>
          <summary>
            {roster.get(w.learner).name}　{flags(w)}
          </summary>
          <p>計画　{roster.get(w.learner).plan || '未設定'}</p>
          {w.answers.map((a) => (
            <p key={a.started}>
              {date(a.started)} ／ 教材 #{a.item} {a.review ? '復習' : ''}
              　タップ {a.taps.length}回　理由{' '}
              {a.choice === null ? '未回答' : correct(a) ? '○' : '×'}
            </p>
          ))}
          {data.notes
            .filter((n) => n.work === w.id && !n.item)
            .map((n) => (
              <p key={n.id}>
                {date(n.at)}　{n.body}
              </p>
            ))}
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const f = e.target
              if (
                await send('/teacher/support/' + w.id, { body: f.note.value })
              )
                f.reset()
            }}
          >
            <input
              required
              name="note"
              maxLength={300}
              placeholder="声かけ・補足説明など"
            />
            <button>支援を記録</button>
          </form>
        </details>
      ))}
    </>
  )
}

export default function Teacher(props) {
  const { data, send, read } = props
  const [tab, setTab] = useState(0)
  const reports = data.notes.filter((n) => n.item)
  return (
    <>
      <nav>
        {['学習状況', '教材確認', '登録・配信', '危険報告'].map((s, i) => (
          <button
            key={s}
            className={tab === i ? 'go' : ''}
            onClick={() => setTab(i)}
          >
            {s}
          </button>
        ))}
      </nav>
      {tab === 0 && <Overview {...props} />}
      {tab === 1 && (
        <>
          <details>
            <summary>
              確認済み {data.materials.length} 件 ／ 承認{' '}
              {data.materials.filter((m) => !m.excluded).length} 件
            </summary>
            {data.materials.map((m) => (
              <p key={m.id}>
                #{m.id} {m.label}　{m.excluded || '承認'}
              </p>
            ))}
          </details>
          <Candidates {...props} />
        </>
      )}
      {tab === 2 && <Assign {...props} />}
      {tab === 3 && (
        <>
          <p>報告 {reports.length} 件</p>
          {reports.map((n) => (
            <section key={n.id}>
              <strong>
                教材 #{n.item}　{date(n.at)}　{n.decision || '未確認'}
              </strong>
              <Snapshot
                read={read}
                path={'/teacher/image/' + n.item}
                points={[n]}
              />
              <p>{n.body}</p>
              {['KYT候補', '除外'].map((d) => (
                <button
                  key={d}
                  onClick={() =>
                    send(
                      '/teacher/reports/' +
                        n.id +
                        '?decision=' +
                        encodeURIComponent(d),
                      {},
                    )
                  }
                >
                  {d}
                </button>
              ))}
            </section>
          ))}
        </>
      )}
    </>
  )
}
