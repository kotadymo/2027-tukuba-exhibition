import { useState, useEffect } from 'react'

import { Snapshot } from './StudyPage.jsx'

export const purpose = {
  learn: '学習',
  review: '復習専用',
  pre: '事前評価',
  post: '事後評価',
  exhibit: '展示用（配信なし）',
}

function Candidate({ read, item, done, send }) {
  const [id, choose] = useState(item.id)
  const [start] = useState(() => Date.now())
  const [mode, setMode] = useState(item.fixed || 'learn')
  const c = item.members.find((m) => m.id === id) || item
  async function save(excluded) {
    if (
      await send('/teacher/candidates/' + c.id, {
        source: c.source,
        excluded,
        purpose: mode,
        seconds: Math.min(86400, (Date.now() - start) / 1000),
        group: item.members.map((m) => m.source),
      })
    )
      done()
  }
  return (
    <section>
      <h3>
        候補 #{c.id}　{item.members.length}件
      </h3>
      <small>{item.capture}</small>
      <small>検出信頼度　{(100 * c.confidence).toFixed(1)}%</small>
      {item.members.length > 1 && (
        <select
          aria-label="代表画像"
          value={c.id}
          onChange={(e) => choose(+e.target.value)}
        >
          {item.members.map((m) => (
            <option value={m.id} key={m.id}>
              #{m.id} {m.ms ?? '—'} ms ／ {(100 * m.confidence).toFixed(1)}%
            </option>
          ))}
        </select>
      )}
      <Snapshot
        key={c.id}
        read={read}
        path={'/teacher/preview/' + c.id}
        box={c.box}
      />
      <strong>{c.reason}</strong>
      <p>誤答　{c.wrong}</p>
      <p>{c.explanation}</p>
      <label>
        撮影元の用途
        <select
          disabled={!!item.fixed}
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          {Object.entries(purpose).map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <button className="go" onClick={() => save('')}>
        承認
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(e.target.why.value)
        }}
      >
        <select name="why">
          {['誤検出', '正解領域', '危険理由', '不鮮明', '重複', 'その他'].map(
            (x) => (
              <option key={x}>{x}</option>
            ),
          )}
        </select>
        <button>除外</button>
      </form>
    </section>
  )
}

export function Candidates({ read, send, data }) {
  const [page, setPage] = useState({ items: [] })
  const [before, setBefore] = useState(null)
  const [grouped, setGrouped] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    read(
      '/teacher/candidates?grouped=' +
        grouped +
        (before ? '&before=' + before : ''),
    )
      .then((p) => {
        if (live) {
          setPage(p)
          setError('')
        }
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [before, read, grouped, data])
  return (
    <>
      <p>
        未確認 {page.raw}件 → {page.groups}場面　
        {page.raw ? Math.round((1 - page.groups / page.raw) * 100) : 0}% 削減　
        {error}
      </p>
      <label>
        <input
          type="checkbox"
          checked={grouped}
          onChange={() => {
            setGrouped(!grouped)
            setBefore(null)
          }}
        />{' '}
        同じ撮影・ルールで1秒以内に続く候補をまとめる
      </label>
      <p>
        承認・除外は表示した場面全体に適用します。用途は最初の承認で撮影元ごとに固定されます。
      </p>
      <button disabled={!before} onClick={() => setBefore(null)}>
        先頭へ
      </button>
      <button disabled={!page.before} onClick={() => setBefore(page.before)}>
        次の20場面
      </button>
      <div className="cards">
        {page.items.map((c) => (
          <Candidate
            read={read}
            key={c.source + '-' + grouped + '-' + c.fixed}
            item={c}
            send={send}
            done={() =>
              setPage((p) => ({
                ...p,
                items: p.items.filter((m) => m.id !== c.id),
              }))
            }
          />
        ))}
      </div>
    </>
  )
}

function Edit({ m, send, read }) {
  const [boxes, setBoxes] = useState(m.boxes)
  const [point, setPoint] = useState(null)
  function add(p) {
    if (!point) return setPoint(p)
    const rect = [
      Math.min(point.x, p.x),
      Math.min(point.y, p.y),
      Math.max(point.x, p.x),
      Math.max(point.y, p.y),
    ]
    if (rect[0] < rect[2] && rect[1] < rect[3]) setBoxes([...boxes, rect])
    setPoint(null)
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = e.target
        send('/teacher/materials/' + m.id + '/revise', {
          boxes,
          correct_reason: f.right.value,
          wrong_reason: f.wrong.value,
          explanation: f.explain.value,
          excluded: f.exclude.value,
        })
      }}
    >
      <div>
        <p>
          同じ危険理由で正解にする範囲を追加します。
          {point ? '反対側の角を選択' : '矩形の角を2点選択'}
          。配信済みの問題は変わりません。
        </p>
        <Snapshot
          path={'/teacher/image/' + m.id}
          read={read}
          boxes={boxes}
          onPoint={add}
          points={point ? [point] : []}
        />
        {boxes.map((box, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setBoxes(boxes.filter((_, j) => i !== j))}
          >
            枠{i + 1}を削除
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setBoxes(m.boxes)
            setPoint(null)
          }}
        >
          元に戻す
        </button>
      </div>
      <div className="revision-fields">
        <label>
          正答
          <input name="right" required defaultValue={m.label} />
        </label>
        <label>
          誤答
          <input name="wrong" required defaultValue={m.wrong} />
        </label>
        <label>
          解説
          <textarea name="explain" required defaultValue={m.explanation} />
        </label>
        <label>
          承認状態
          <select name="exclude" defaultValue={m.excluded}>
            {[
              '',
              '誤検出',
              '正解領域',
              '危険理由',
              '不鮮明',
              '重複',
              'その他',
            ].map((k) => (
              <option key={k} value={k}>
                {k || '承認'}
              </option>
            ))}
          </select>
        </label>
        <button className="go" disabled={!boxes.length || !!point}>
          新版を保存
        </button>
      </div>
    </form>
  )
}

export function Library({ data, send, read }) {
  const [current, setCurrent] = useState(null)
  const latest = data.materials.filter((m) => !m.archived)
  const approved = latest.filter((m) => !m.excluded)
  const reasons = [
    ...new Set(latest.filter((m) => m.excluded).map((m) => m.excluded)),
  ]
  const times = latest.filter((m) => m.seconds != null)
  return (
    <section>
      <h3>
        確認済み {latest.length} 場面 ／ 元候補{' '}
        {latest.reduce((v, m) => v + m.members, 0)}件
      </h3>
      <p>
        承認 {approved.length}（うち改訂版{' '}
        {approved.filter((m) => m.revision > 1).length}）　承認率{' '}
        {latest.length
          ? ((100 * approved.length) / latest.length).toFixed(1) + '%'
          : '—'}
        　平均表示〜操作{' '}
        {times.length
          ? (times.reduce((v, m) => v + m.seconds, 0) / times.length).toFixed(
              1,
            ) + '秒'
          : '—'}
      </p>
      <p>
        {reasons
          .map(
            (r) =>
              r + ' ' + latest.filter((m) => m.excluded === r).length + '件',
          )
          .join(' ／ ')}
      </p>
      {latest.map((m) => (
        <div key={m.id} className="revision">
          <button
            aria-expanded={current === m.id}
            onClick={() => setCurrent(current === m.id ? null : m.id)}
          >
            #{m.id} 第{m.revision}版 ／ {purpose[m.purpose]} ／{' '}
            {m.excluded || '承認'}　{m.label}
          </button>
          {current === m.id && <Edit m={m} send={send} read={read} />}
        </div>
      ))}
    </section>
  )
}
