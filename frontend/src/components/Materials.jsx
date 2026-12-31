import { useState, useEffect } from 'react'

import { Snapshot } from './StudyPage.jsx'

export const purpose = {
  learn: '学習',
  review: '復習専用',
  pre: '事前評価',
  post: '事後評価',
  exhibit: '展示用（配信なし）',
}

function Candidate({ read, item, done, send, checked, toggle }) {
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
      <label>
        <input type="checkbox" checked={checked} onChange={toggle} />{' '}
        一括除外の対象
      </label>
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

export function Candidates({ read, send, data, jobId }) {
  const [marked, mark] = useState([])
  const [reason, setReason] = useState('重複')
  const [page, setPage] = useState({ items: [] })
  const [before, setBefore] = useState(null)
  const [grouped, setGrouped] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    read(
      '/teacher/candidates?grouped=' +
        grouped +
        (jobId ? '&job_id=' + jobId : '') +
        (before ? '&before=' + before : ''),
    )
      .then((p) => {
        if (live) {
          mark([])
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
  }, [before, read, grouped, data, jobId])
  if (error)
    return <p role="alert">{error}　上部の再読み込みをお試しください。</p>
  if (page.raw == null) return <p role="status">候補を読み込んでいます…</p>
  if (!page.raw)
    return (
      <section>
        <h3>未確認の候補はありません</h3>
        <p>承認済みの教材は「教材一覧・改訂」で確認できます。</p>
      </section>
    )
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
      <div>
        <select
          aria-label="一括除外理由"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        >
          {['重複', '不鮮明', '誤検出', '正解領域', '危険理由', 'その他'].map(
            (r) => (
              <option key={r}>{r}</option>
            ),
          )}
        </select>
        <button
          disabled={!marked.length}
          onClick={async () => {
            const items = page.items
              .filter((c) => marked.includes(c.source))
              .map((c) => ({
                source: c.source,
                group: c.members.map((m) => m.source),
                excluded: reason,
                purpose: c.fixed || 'learn',
              }))
            if (
              items.length &&
              confirm(
                items.length +
                  '場面（計' +
                  items.reduce((sum, i) => sum + i.group.length, 0) +
                  '件）を「' +
                  reason +
                  '」で除外しますか？',
              )
            ) {
              if (await send('/teacher/exclude-batch', { items })) mark([])
            }
          }}
        >
          選択した{marked.length}場面を除外
        </button>
      </div>
      <div className="cards">
        {page.items.map((c) => (
          <Candidate
            read={read}
            key={c.source + '-' + grouped + '-' + c.fixed}
            item={c}
            checked={marked.includes(c.source)}
            toggle={() =>
              mark((old) =>
                old.includes(c.source)
                  ? old.filter((id) => id !== c.source)
                  : [...old, c.source],
              )
            }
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

export function Library({ data, send, read, root }) {
  const [current, setCurrent] = useState(
    data.materials.find((m) => m.root === root && !m.archived)?.id,
  )
  const [query, search] = useState('')
  const [status, setStatus] = useState('')
  const [day, setDay] = useState('')
  const [capture, setCapture] = useState('')
  const [focus, setFocus] = useState(root)
  const [limit, more] = useState(12)
  const latest = data.materials.filter((m) => !m.archived)
  const filtered = latest.filter(
    (m) =>
      (!focus || m.root === focus) &&
      (!query || m.label.includes(query)) &&
      (!capture || m.capture === capture) &&
      (!day || m.captured?.startsWith(day)) &&
      (!status || Boolean(m.excluded) === (status === 'excluded')),
  )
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
      <div>
        {focus && <button onClick={() => setFocus(null)}>全教材に戻る</button>}
        <input
          type="search"
          placeholder="危険理由を検索"
          aria-label="危険理由を検索"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="承認状態で絞り込み"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">全状態</option>
          <option value="approved">承認</option>
          <option value="excluded">除外</option>
        </select>
        <select
          aria-label="撮影元で絞り込み"
          value={capture}
          onChange={(e) => setCapture(e.target.value)}
        >
          <option value="">全撮影元</option>
          {[...new Set(latest.map((m) => m.capture).filter(Boolean))].map(
            (c) => (
              <option key={c}>{c}</option>
            ),
          )}
        </select>
        <label>
          フレーム記録日
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <p>該当 {filtered.length} 件</p>
      </div>
      <div className="cards">
        {filtered.slice(0, limit).map((m) => (
          <div
            key={m.id}
            className="revision"
            style={{ gridColumn: current === m.id ? '1/-1' : undefined }}
          >
            {current !== m.id && (
              <Snapshot
                read={read}
                path={'/teacher/image/' + m.id}
                boxes={m.boxes}
              />
            )}
            <button
              aria-expanded={current === m.id}
              onClick={() => setCurrent(current === m.id ? null : m.id)}
            >
              #{m.id} 第{m.revision}版 ／ {purpose[m.purpose]} ／{' '}
              {m.excluded || '承認'}　{m.label}
            </button>
            {current === m.id && (
              <>
                <Edit m={m} send={send} read={read} />
                <h3>改訂履歴</h3>
                <div className="comparisons">
                  {data.materials
                    .filter((v) => v.root === m.root)
                    .map((v) => (
                      <article key={v.id}>
                        <strong>
                          第{v.revision}版 ／ {v.excluded || '承認'}　
                          {new Date(v.reviewed).toLocaleString('ja-JP')}
                        </strong>
                        <Snapshot
                          read={read}
                          path={'/teacher/image/' + v.id}
                          boxes={v.boxes}
                        />
                        <p>正答　{v.label}</p>
                        <p>誤答　{v.wrong}</p>
                        <p>解説　{v.explanation}</p>
                      </article>
                    ))}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      {limit < filtered.length && (
        <button onClick={() => more(limit + 12)}>さらに12件表示</button>
      )}{' '}
    </section>
  )
}
