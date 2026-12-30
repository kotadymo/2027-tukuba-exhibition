import { useState } from 'react'
import { date } from './StudyPage.jsx'
import { purpose } from './Materials.jsx'

const day = 86400000
function metric(rows, test) {
  const n = rows.filter(test).length
  return rows.length
    ? Math.round((n * 100) / rows.length) + '% (' + n + '/' + rows.length + ')'
    : '—'
}
function Summary({ works, review = false }) {
  const answers = works.flatMap((w) =>
    w.answers.filter((a) => a.review === review),
  )
  return (
    <>
      <td>{review ? '—' : metric(works, (w) => w.completed)}</td>
      <td>
        {metric(
          answers.filter((a) => a.taps.length),
          (a) => a.taps[0].hit,
        )}
      </td>
      <td>
        {metric(
          answers.filter((a) => a.choice !== null),
          (a) => a.choice === a.correct,
        )}
      </td>
    </>
  )
}
function Table({ children }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>対象</th>
            <th>完了</th>
            <th>箇所初回</th>
            <th>理由</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
export function Analysis({ data }) {
  const [days, setDays] = useState(0)
  const [uid, select] = useState(null)
  const [mode, setMode] = useState('learn')
  const [period, setPeriod] = useState(7)
  const user = data.roster.find((u) => u.id === uid) || data.roster[0]
  if (!user) return <p>生徒を登録してください。</p>
  const materials = new Map(data.materials.map((m) => [m.id, m]))
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  const all = data.works
    .filter(
      (w) =>
        w.learner === user.id &&
        materials.get(tasks.get(w.task).items[0]).purpose === mode,
    )
    .sort(
      (a, b) =>
        Date.parse(tasks.get(b.task).assigned) -
        Date.parse(tasks.get(a.task).assigned),
    )
  const rows = all.filter(
    (w) =>
      !days ||
      Date.parse(tasks.get(w.task).assigned) >= Date.now() - days * day,
  )
  const closed = rows.filter(
    (w) => Date.parse(tasks.get(w.task).due) < Date.now(),
  )
  const streak = closed.findIndex((w) => w.status !== 'new')
  const reasons = [
    ...new Set(rows.flatMap((w) => w.answers.map((a) => a.reason))),
  ]
  const notes = data.notes.filter(
    (n) => !n.item && all.some((w) => w.id === n.work),
  )
  return (
    <>
      <section>
        <h3>課題を横断した学習記録</h3>
        <select
          aria-label="分析対象"
          value={user.id}
          onChange={(e) => select(+e.target.value)}
        >
          {data.roster.map((u) => (
            <option value={u.id} key={u.id}>
              {u.group} ／ {u.name}
            </option>
          ))}
        </select>
        <select value={days} onChange={(e) => setDays(+e.target.value)}>
          <option value={0}>全期間</option>
          <option value={7}>過去7日</option>
          <option value={30}>過去30日</option>
        </select>
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          {['learn', 'pre', 'post'].map((k) => (
            <option value={k} key={k}>
              {purpose[k]}
            </option>
          ))}
        </select>
        <p>
          配信日基準 ／ 期限経過後の連続未開始{' '}
          {streak < 0 ? closed.length : streak} 回 ／ 最終操作{' '}
          {date(
            rows
              .flatMap((w) => w.history.map((h) => h.at))
              .sort()
              .at(-1),
          )}
        </p>
        <Table>
          <tr>
            <td>通常回答</td>
            <Summary works={rows} />
          </tr>
          <tr>
            <td>復習</td>
            <Summary works={rows} review />
          </tr>
          {rows.map((w) => (
            <tr key={w.id}>
              <td>{tasks.get(w.task).title}</td>
              <Summary works={[w]} />
            </tr>
          ))}
        </Table>
        <h3>累積完了率（配信順）</h3>
        {rows
          .slice()
          .reverse()
          .map((w, i) => {
            const slice = rows.slice(-i - 1)
            return (
              <div key={w.id}>
                {tasks.get(w.task).title}　
                <progress
                  max={slice.length}
                  value={slice.filter((x) => x.completed).length}
                />{' '}
                {metric(slice, (x) => x.completed)}
              </div>
            )
          })}
        <h3>理由別の回答（古い順・復習を除く）</h3>
        {reasons.map((r) => {
          const answers = rows
            .slice()
            .reverse()
            .flatMap((w) =>
              w.answers.filter(
                (a) => !a.review && a.reason === r && a.choice !== null,
              ),
            )
          if (!answers.length) return null
          const n = answers
            .slice()
            .reverse()
            .findIndex((a) => a.choice === a.correct)
          return (
            <p key={r}>
              #{r} {materials.get(answers[0].item).label}　
              {answers
                .map((a) => (a.choice === a.correct ? '○' : '×'))
                .join(' ')}
              　連続誤答 {n < 0 ? answers.length : n} 回
            </p>
          )
        })}
      </section>
      <section>
        <h3>計画と実績</h3>
        {data.plans
          .filter((p) => p.learner === user.id)
          .map((p, i) => {
            const start = data.works.find((w) => w.id === p.work)?.history[0]
              ?.at
            return (
              <p key={i}>
                {date(p.at)}　{p.body}{' '}
                {p.work && (
                  <>
                    {' '}
                    ／{' '}
                    {
                      tasks.get(data.works.find((w) => w.id === p.work).task)
                        .title
                    }
                    　予定 {date(p.scheduled)} ／ 開始 {date(start)}{' '}
                    {start &&
                      '（差 ' +
                        Math.round(
                          (Date.parse(start) - Date.parse(p.scheduled)) / 60000,
                        ) +
                        '分）'}
                  </>
                )}
              </p>
            )
          })}
      </section>
      <section>
        <h3>個別支援の前後</h3>
        <label>
          前後それぞれ{' '}
          <select value={period} onChange={(e) => setPeriod(+e.target.value)}>
            <option value="7">7日</option>
            <option value="14">14日</option>
            <option value="30">30日</option>
          </select>
        </label>
        <p>
          期間フィルターとは独立して、同じ用途で各期間内に配信・期限到来した課題を比較します。支援の因果効果は示しません。
        </p>
        {!notes.length && '支援記録なし'}
        {notes.map((n) => {
          const time = Date.parse(n.at)
          function within(lo, hi) {
            return all
              .filter((w) => {
                const t = tasks.get(w.task)
                return (
                  Date.parse(t.assigned) >= lo &&
                  Date.parse(t.due) < hi &&
                  Date.parse(t.due) <= Date.now()
                )
              })
              .map((w) => ({
                ...w,
                completed: Date.parse(w.completed) < hi,
                answers: w.answers.filter((a) => Date.parse(a.answered) < hi),
              }))
          }
          return (
            <div key={n.id}>
              <p>
                {date(n.at)}　{n.body}{' '}
                {time + period * day > Date.now() ? '（観察期間中）' : ''}
              </p>
              <Table>
                <tr>
                  <td>前</td>
                  <Summary works={within(time - period * day, time)} />
                </tr>
                <tr>
                  <td>後</td>
                  <Summary works={within(time, time + period * day)} />
                </tr>
              </Table>
            </div>
          )
        })}
      </section>
    </>
  )
}

export function Simulation({ data, send }) {
  return (
    <>
      <section>
        <h3>模擬クラスを生成</h3>
        <button
          className="go"
          onClick={() =>
            send('/teacher/simulate', {
              seed: 2027,
              count: 35,
              days: 30,
              tasks: 10,
              missing: 10,
              pause: 15,
              accuracy: 75,
            })
          }
          disabled={data.simulations.some((s) => s.seed === 2027)}
        >
          展示用の模擬クラスを準備（35人・10課題）
        </button>
        <p>「教材分析」で模擬#2027を選択すると、合成した回答を確認できます。</p>
        <p>
          承認済み学習用画像を使います。模擬クラスは「模擬#」で区別し、CSVの
          simulated に記録します。
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(
              '/teacher/simulate',
              Object.fromEntries(
                [...new FormData(e.target)].map(([k, v]) => [k, +v]),
              ),
            )
          }}
        >
          {[
            ['seed', 'シード', 42, 0, 999999],
            ['count', '人数', 35, 1, 50],
            ['days', '日数', 30, 2, 365],
            ['tasks', '課題数', 10, 1, 30],
            ['missing', '未開始 %', 10, 0, 100],
            ['pause', '中断 %', 15, 0, 100],
            ['accuracy', '正答確率 %', 75, 0, 100],
          ].map(([k, t, v, min, max]) => (
            <label key={k}>
              {t}
              <input
                name={k}
                type="number"
                min={min}
                max={max}
                defaultValue={v}
                required
                style={{ width: 106 }}
              />
            </label>
          ))}
          <button className="go">模擬データ生成</button>
        </form>
        {data.simulations.map((s) => (
          <p key={s.seed}>
            模擬#{s.seed}　{s.count}名 ／ {s.tasks}課題{' '}
            <button
              onClick={() => {
                const name = '模擬#' + s.seed
                if (
                  window.prompt(
                    '模擬履歴と報告を削除します。確認のため ' +
                      name +
                      ' と入力してください',
                  ) === name
                )
                  send(
                    '/teacher/simulation/' +
                      s.seed +
                      '/clear?confirmation=' +
                      encodeURIComponent(name),
                    {},
                  )
              }}
            >
              この模擬クラスを削除
            </button>
          </p>
        ))}
      </section>
      <details>
        <summary>個別データの削除</summary>
        <p>
          支援記録・報告と成績が消え、集計の分母が変わります。事前にバックアップしてください。
        </p>
        {data.roster
          .filter((u) => !u.group.startsWith('模擬#'))
          .map((u) => (
            <div key={u.id}>
              {u.group} ／ {u.name}
              <button
                onClick={() => {
                  const label = u.group + '/' + u.name
                  if (
                    window.prompt(
                      '削除は取り消せません。 ' + label + ' と入力して削除',
                    ) === label
                  )
                    send('/teacher/learner/' + u.id + '/erase', {
                      group: u.group,
                      name: u.name,
                      code: u.code,
                    })
                }}
              >
                削除
              </button>
            </div>
          ))}
      </details>
    </>
  )
}
