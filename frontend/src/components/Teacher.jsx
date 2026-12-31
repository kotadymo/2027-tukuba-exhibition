import { ClassSummary, Quality } from './Insights.jsx'
import StudyNav from './StudyNav.jsx'
import { LinearProgress, Chip } from '@mui/material'
import { useState } from 'react'
import { Snapshot, date, states } from './StudyPage.jsx'
import { Candidates, Library, purpose } from './Materials.jsx'
import { Analysis, Simulation } from './Analysis.jsx'
function Assign({ data, send, read }) {
  const [mode, setMode] = useState('learn')
  const groups = [
    ...new Set(
      data.roster
        .filter((u) => !u.group.startsWith('模擬#'))
        .map((u) => u.group),
    ),
  ]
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
          <button className="go">登録</button>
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
              purpose: mode,
              confidence: f.confidence.checked,
              cohort: f.cohort.value,
              assistance: f.assistance.value,
              captions:
                mode === 'learn'
                  ? Object.fromEntries(
                      new FormData(f)
                        .getAll('items')
                        .map((id) => [
                          id,
                          f.elements.namedItem('caption-' + id).value.trim(),
                        ]),
                    )
                  : {},
              due: new Date(f.due.value).toISOString(),
              items: new FormData(f).getAll('items').map(Number),
            })
          }}
        >
          <select required aria-label="配信先クラス" name="classroom">
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select
            aria-label="課題用途"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {['learn', 'pre', 'post'].map((k) => (
              <option value={k} key={k}>
                {purpose[k]}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" name="confidence" />
            理由回答後に自信度を尋ねる
          </label>
          <input name="cohort" maxLength={80} placeholder="実験群（任意）" />
          <input
            name="assistance"
            maxLength={200}
            placeholder="支援条件（任意）"
          />
          <input name="topic" required placeholder="課題名" />
          <label>
            期限
            <input type="datetime-local" name="due" required />
          </label>
          <div style={{ width: '100%' }}>
            {data.materials
              .filter((m) => !m.archived && !m.excluded && m.purpose === mode)
              .map((m) => (
                <details key={m.id}>
                  <summary>
                    <label>
                      <input type="checkbox" name="items" value={m.id} />#{m.id}
                      　{m.label}
                    </label>
                  </summary>
                  {mode === 'learn' && (
                    <input
                      maxLength={50}
                      name={'caption-' + m.id}
                      placeholder="生徒向け作業名（正解を書かない）"
                    />
                  )}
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

function Manage({ data, send }) {
  return (
    <section>
      <h3>配信管理</h3>
      <p>停止中は生徒の一覧から非表示になります。取消後も記録は残ります。</p>
      {data.tasks
        .filter((t) => !t.simulated)
        .map((t) => {
          const update = (body) =>
            send('/teacher/tasks/' + t.id, { version: t.version, ...body })
          const c = t.conditions
          return (
            <details key={t.id}>
              <summary>
                {t.group} ／ {t.title}　
                {
                  { open: '配信中', paused: '停止中', cancelled: '取消済み' }[
                    t.state
                  ]
                }
                　期限 {date(t.due)}
              </summary>
              <p>
                実験群 {c.cohort || '—'} ／ 支援 {c.assistance || '—'} ／ 自信度{' '}
                {c.confidence ? 'あり' : 'なし'}
              </p>
              {c.materials?.map((m) => (
                <p key={m.id}>
                  教材 #{m.id} 第{m.revision}版 ／{' '}
                  {m.inference?.model || 'モデル不明'} ／ 信頼度閾値{' '}
                  {m.inference?.confidence ?? '不明'} ／ IoU{' '}
                  {m.inference?.iou_threshold ?? '不明'} ／{' '}
                  {m.inference?.rule || 'ルール不明'} ／{' '}
                  {m.digest ? '動画照合済み' : '動画内容の照合なし'}
                </p>
              ))}
              {t.state !== 'cancelled' && (
                <>
                  {c.locked ? (
                    <p>評価開始済み・期限固定</p>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        update({
                          due: new Date(e.target.deadline.value).toISOString(),
                        })
                      }}
                    >
                      <input
                        aria-label="新しい期限"
                        name="deadline"
                        type="datetime-local"
                        required
                      />
                      <button>期限変更</button>
                    </form>
                  )}
                  <button
                    onClick={() =>
                      update({ state: t.state === 'open' ? 'paused' : 'open' })
                    }
                  >
                    {t.state === 'open' ? '配信停止' : '配信再開'}
                  </button>
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          t.title + ' の配信を取り消します。再開できません。',
                        )
                      )
                        update({ state: 'cancelled' })
                    }}
                  >
                    配信取消
                  </button>
                </>
              )}
              {t.changes.map((v, i) => (
                <p key={i}>
                  {date(v.at)} ／{' '}
                  {
                    { open: '配信中', paused: '停止中', cancelled: '取消済み' }[
                      v.state
                    ]
                  }{' '}
                  ／ 期限 {date(v.due)}
                </p>
              ))}
            </details>
          )
        })}
    </section>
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
        <Snapshot read={read} path={'/teacher/image/' + m.id} boxes={m.boxes} />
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
  const [selectedGroup, choose] = useState(null)
  const group = data.roster.some((u) => u.group === selectedGroup)
    ? selectedGroup
    : data.tasks.find((t) => !t.simulated)?.group || data.roster[0]?.group || ''
  const tasks = data.tasks.filter((t) => t.group === group)
  const task = tasks.find((t) => t.id === taskId) || tasks[0]
  const summary = (
    <ClassSummary
      group={group}
      choose={choose}
      selectTask={setTask}
      read={read}
      data={data}
    />
  )
  if (!task)
    return (
      <>
        {summary}
        <p>「教材確認」で承認後、「登録・配信」で課題を作成してください。</p>
      </>
    )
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
      !w.completed &&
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
      {summary}
      <h3>課題ごとの状況</h3>
      <select
        aria-label="課題"
        value={task.id}
        onChange={(e) => setTask(+e.target.value)}
      >
        {tasks.map((t) => (
          <option key={t.id} value={t.id}>
            #{t.id} {t.group} ／ {t.title}
          </option>
        ))}
      </select>
      <p>
        配信 {date(task.assigned)}　期限 {date(task.due)}
      </p>
      <div className="kpis">
        {[
          ['完了率', rate(works, (w) => w.completed)],
          ['未提出', works.filter((w) => !w.completed).length + '人'],
          [
            '理由正答率',
            rate(
              rows.filter((a) => a.choice !== null),
              correct,
            ),
          ],
          ['支援候補', works.filter((w) => flags(w)).length + '人'],
        ].map(([title, value]) => (
          <section key={title}>
            <span>{title}</span>
            <strong>{value.split('（')[0]}</strong>
            <small>
              {value.includes('（')
                ? '対象 ' + value.split('（')[1].slice(0, -1)
                : ''}
            </small>
          </section>
        ))}
      </div>
      <section>
        <h3>
          生徒別の進み具合　未開始{' '}
          {works.filter((w) => w.status === 'new').length}人
        </h3>
        <LinearProgress
          aria-label="完了率"
          variant="determinate"
          value={
            (100 * works.filter((w) => w.completed).length) /
            (works.length || 1)
          }
        />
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
                    <Chip
                      size="small"
                      color={
                        w.completed
                          ? 'success'
                          : w.status === 'paused'
                            ? 'warning'
                            : 'default'
                      }
                      label={states[w.status]}
                    />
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
                  boxes={m.boxes}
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
  const [root, setRoot] = useState(null)
  const ids = new Set(
    data.tasks.filter((t) => t.state === 'open').map((t) => t.id),
  )
  const active = {
    ...data,
    tasks: data.tasks.filter((t) => ids.has(t.id)),
    works: data.works.filter((w) => ids.has(w.task)),
  }
  const reports = data.notes.filter((n) => n.item)
  return (
    <>
      <div className="staff-layout">
        <StudyNav
          staff
          tab={tab}
          onChange={(i) => {
            setRoot(null)
            setTab(i)
          }}
        />
        <div className="staff-main" key={tab}>
          <h2>
            {
              [
                '学習状況',
                '教材確認',
                '登録・配信',
                '危険報告',
                '教材・品質',
                '推移・支援',
                '模擬・管理',
                '教材分析',
              ][tab]
            }
          </h2>
          {tab === 0 && (
            <div className="shortcuts">
              <button onClick={() => setTab(1)}>教材を確認</button>
              <button onClick={() => setTab(3)}>
                未確認の報告　{reports.filter((n) => !n.decision).length}件
              </button>
              <button className="go" onClick={() => setTab(2)}>
                ＋ 課題を作成
              </button>
            </div>
          )}
          {tab === 0 && <Overview {...props} data={active} />}
          {tab === 1 && <Candidates {...props} />}
          {tab === 4 && <Library {...props} root={root} />}
          {tab === 7 && (
            <Quality
              {...props}
              data={active}
              openMaterial={(id) => {
                setRoot(id)
                setTab(4)
                window.scrollTo(0, 0)
              }}
            />
          )}
          {tab === 5 && <Analysis data={active} />}
          {tab === 6 && <Simulation {...props} />}
          {tab === 2 && (
            <>
              <Assign {...props} />
              <Manage {...props} />
            </>
          )}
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
        </div>
      </div>{' '}
    </>
  )
}
