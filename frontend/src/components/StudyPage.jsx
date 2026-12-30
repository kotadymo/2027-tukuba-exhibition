import { useEffect, useState } from 'react'
import { apiRequest, apiResourceUrl } from '../services/api.js'
import Teacher from './Teacher.jsx'
import './Study.css'

export const date = (v) => (v ? new Date(v).toLocaleString('ja-JP') : '—')
export const states = {
  new: '未開始',
  active: '学習中',
  paused: '中断中',
  done: '完了',
}
export function Photo({ src, box, points = [], onPoint }) {
  const [x, y, r, b] = box || []
  return (
    <div
      className="study-photo"
      style={{ cursor: onPoint ? 'crosshair' : 'default' }}
      onClick={(e) => {
        if (!onPoint) return
        const rect = e.currentTarget.getBoundingClientRect()
        onPoint({
          x: (e.clientX - rect.left) / rect.width,
          y: (e.clientY - rect.top) / rect.height,
        })
      }}
    >
      <img src={src} draggable={false} alt="危険予知教材" />
      {box && (
        <span
          style={{
            position: 'absolute',
            border: '3px solid #baff51',
            left: x * 100 + '%',
            top: y * 100 + '%',
            width: (r - x) * 100 + '%',
            height: (b - y) * 100 + '%',
          }}
        />
      )}
      {points.map((p, i) => (
        <i key={i} style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }} />
      ))}
    </div>
  )
}

export function Snapshot({ read, path, ...props }) {
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    read(path)
      .then((v) => {
        if (live) setImage('data:image/jpeg;base64,' + v)
      })
      .catch(() => {
        if (live) setError(true)
      })
    return () => {
      live = false
    }
  }, [path, read])
  return image ? (
    <Photo src={image} {...props} />
  ) : error ? (
    '画像取得失敗'
  ) : (
    '読み込み中…'
  )
}

function Question({ work: w, send, read, act }) {
  const [report, setReport] = useState(false)
  const [point, setPoint] = useState(null)
  const answered = w.correct !== undefined
  return (
    <section>
      <h3>
        {w.title}　{w.review ? '復習' : w.index + ' / ' + w.total + ' 問'}
      </h3>
      {w.hint && <p>前回の解説　{w.hint}</p>}
      <h2>
        {report
          ? 'ほかの危険箇所を選択'
          : answered
            ? w.choice === w.correct
              ? '理由は正解です'
              : '理由を確認しましょう'
            : w.choices
              ? 'なぜ危険ですか？'
              : w.tries
                ? 'もう一度、危険箇所を選んでください'
                : '危険箇所をタップしてください'}
      </h2>
      <Snapshot
        key={w.item}
        read={read}
        path={'/work/' + w.id + '/image/' + w.item}
        box={w.box}
        points={point ? [point] : []}
        onPoint={report ? setPoint : w.choices ? null : (p) => act(w, 'tap', p)}
      />
      {report ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              await send('/work/' + w.id + '/report', {
                item: w.item,
                ...point,
                body: e.target.body.value,
              })
            ) {
              setReport(false)
              setPoint(null)
            }
          }}
        >
          <input
            name="body"
            required
            maxLength={300}
            placeholder="危険だと思う理由"
          />
          <button disabled={!point}>教員に報告</button>
          <button
            type="button"
            onClick={() => {
              setReport(false)
              setPoint(null)
            }}
          >
            取消
          </button>
        </form>
      ) : (
        <>
          {answered ? (
            <>
              <p>正しい理由　{w.choices[w.correct]}</p>
              <p>{w.explanation}</p>
              <button className="go" onClick={() => act(w, 'next')}>
                {w.review || w.index === w.total ? '完了する' : '次の問題'}
              </button>
            </>
          ) : (
            w.choices?.map((s, i) => (
              <button key={i} onClick={() => act(w, 'reason', { choice: i })}>
                {s}
              </button>
            ))
          )}
          <button onClick={() => setReport(true)}>ほかの危険を報告</button>
          <button onClick={() => act(w, 'pause')}>中断する</button>
        </>
      )}
    </section>
  )
}

function Student({ data, send, read }) {
  const [current, setCurrent] = useState(null)
  const work = data.works.find((w) => w.id === current && w.status === 'active')
  const act = async (w, op, extra = {}) => {
    if (await send('/work/' + w.id, { version: w.version, op, ...extra }))
      setCurrent(w.id)
  }
  if (work)
    return (
      <Question key={work.id} work={work} send={send} read={read} act={act} />
    )
  return (
    <>
      <h2>{data.name} さんの課題</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send('/plan', { body: e.target.plan.value })
        }}
      >
        <label>
          学習計画{' '}
          <input
            name="plan"
            defaultValue={data.plan}
            required
            maxLength={300}
            placeholder="夕食後に3問解く"
          />
        </label>
        <button>計画を保存</button>
      </form>
      {!data.works.length && <p>配信された課題はありません。</p>}
      {data.works.map((w) => (
        <section key={w.id}>
          <h3>
            {w.title}　{states[w.status]}
          </h3>
          <p>
            期限 {date(w.due)} ／ 全{w.total}問
          </p>
          {w.status === 'done' ? (
            <>
              <p>
                初回の箇所正解 {w.first} / {w.total}　理由正解 {w.score} /{' '}
                {w.total}
              </p>
              {w.reviews.map((item) => (
                <button key={item} onClick={() => act(w, 'review', { item })}>
                  教材 #{item} を復習
                </button>
              ))}
            </>
          ) : (
            <button
              className="go"
              onClick={() =>
                w.status === 'active'
                  ? setCurrent(w.id)
                  : act(w, w.status === 'new' ? 'start' : 'resume')
              }
            >
              {w.status === 'new' ? '開始' : '続きから'}
            </button>
          )}
        </section>
      ))}
    </>
  )
}

export default function StudyPage() {
  const [account, setAccount] = useState(null)
  const [data, setData] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(fn) {
    if (busy) return false
    setBusy(true)
    setMessage('')
    try {
      await fn()
      return true
    } catch (e) {
      setMessage(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }
  function load(a) {
    return a.read(a.teacher ? '/teacher/dashboard' : '/me').then(setData)
  }
  function login(e) {
    e.preventDefault()
    const form = e.target
    const headers = { Authorization: 'Bearer ' + form.keycode.value.trim() }
    const a = {
      teacher: form.roleType.value === 'teacher',
      headers,
      read: (path) => apiRequest('/study' + path, { headers }),
    }
    run(async () => {
      await load(a)
      setAccount(a)
    })
  }
  function send(path, body) {
    return run(async () => {
      await apiRequest('/study' + path, {
        method: 'POST',
        headers: account.headers,
        body: JSON.stringify(body),
      })
      await load(account)
      setMessage('保存しました')
    })
  }
  async function download(zip = false) {
    const res = await fetch(
      apiResourceUrl('/study/teacher/' + (zip ? 'reports.zip' : 'export')),
      {
        headers: account.headers,
      },
    )
    if (!res.ok) throw Error('出力できません')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await res.blob())
    link.download = zip ? 'reports.zip' : 'study.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <div className="study">
      <div className="study-bar">
        <h2>安全学習</h2>
        {account && (
          <>
            <button disabled={busy} onClick={() => run(() => load(account))}>
              再読み込み
            </button>
            {account.teacher && (
              <>
                <button onClick={() => run(download)}>CSV出力</button>
                <button onClick={() => run(() => download(true))}>
                  KYT候補 ZIP
                </button>
              </>
            )}
            <button
              disabled={busy}
              onClick={() => {
                setAccount(null)
                setData(null)
                setMessage('')
              }}
            >
              ログアウト
            </button>
          </>
        )}
      </div>
      <div role="status">{busy ? '通信中…' : message}</div>
      <fieldset disabled={busy}>
        {!account ? (
          <section>
            <h3>研究用モード</h3>
            <p>模擬データ用です。氏名などの個人情報を入力しないでください。</p>
            <form onSubmit={login}>
              <select name="roleType" aria-label="利用者">
                <option value="student">生徒</option>
                <option value="teacher">教員</option>
              </select>
              <input
                name="keycode"
                type="password"
                autoComplete="off"
                required
                placeholder="学習コード または 教員キー"
              />
              <button className="go">ログイン</button>
            </form>
          </section>
        ) : account.teacher ? (
          <Teacher data={data} read={account.read} send={send} />
        ) : (
          <Student data={data} read={account.read} send={send} />
        )}
      </fieldset>
    </div>
  )
}
