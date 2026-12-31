import {
  LinearProgress,
  Snackbar,
  Skeleton,
  Chip,
  IconButton,
  Tooltip,
} from '@mui/material'
import Shield from '@mui/icons-material/VerifiedUserOutlined'
import Done from '@mui/icons-material/CheckCircleOutlineRounded'
import Refresh from '@mui/icons-material/RefreshRounded'
import { Steps } from './Workflow.jsx'
import Logout from '@mui/icons-material/LogoutRounded'
import Login from '@mui/icons-material/LoginRounded'
import StudyNav from './StudyNav.jsx'
import { ModeButton } from '../design/Controls.jsx'
import { useEffect, useState, useRef } from 'react'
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
export function Photo({ src, box, boxes, points = [], onPoint, heat = [] }) {
  const [zoom, setZoom] = useState(1)
  const pinch = useRef(null)
  const blockClick = useRef(0)
  const scale = (z) => setZoom(Math.min(3, Math.max(1, z)))
  const distance = (e) =>
    Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY,
    )

  return (
    <>
      <div
        className="photo-scroll"
        onTouchStart={(e) => {
          if (e.touches.length === 2)
            pinch.current = { d: distance(e), z: zoom }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinch.current?.d)
            scale((pinch.current.z * distance(e)) / pinch.current.d)
        }}
        onTouchEnd={() => {
          if (pinch.current) blockClick.current = performance.now() + 400
          pinch.current = null
        }}
        onTouchCancel={() => {
          pinch.current = null
        }}
      >
        <div style={{ width: zoom * 100 + '%' }}>
          <div
            className="study-photo"
            style={{
              width: '100%',
              margin: 0,
              cursor: onPoint ? 'crosshair' : 'default',
            }}
            onClick={(e) => {
              if (!onPoint || performance.now() < blockClick.current) return
              const rect = e.currentTarget.getBoundingClientRect()
              onPoint({
                x: (e.clientX - rect.left) / rect.width,
                y: (e.clientY - rect.top) / rect.height,
              })
            }}
          >
            <img src={src} draggable={false} alt="危険予知教材" />
            {heat.length > 0 && <Heat points={heat} />}
            {(boxes || (box ? [box] : [])).map(([x, y, r, b], index) => (
              <span
                key={index}
                style={{
                  position: 'absolute',
                  border: '3px solid #baff51',
                  background: '#baff511a',
                  boxShadow: 'inset 0 0 0 1px #163500',
                  pointerEvents: 'none',
                  left: x * 100 + '%',
                  top: y * 100 + '%',
                  width: (r - x) * 100 + '%',
                  height: (b - y) * 100 + '%',
                }}
              />
            ))}
            {points.map((p, i) => (
              <i
                key={i}
                style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="magnify">
        <button
          type="button"
          aria-label="縮小"
          disabled={zoom <= 1}
          onClick={() => scale(zoom - 0.5)}
        >
          −
        </button>
        <button type="button" aria-label="原寸に戻す" onClick={() => scale(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          aria-label="拡大"
          disabled={zoom >= 3}
          onClick={() => scale(zoom + 0.5)}
        >
          ＋
        </button>
      </div>
    </>
  )
}

function Heat({ points }) {
  const canvas = useRef(null)
  useEffect(() => {
    const ctx = canvas.current.getContext('2d')
    const w = 600,
      h = 400
    ctx.clearRect(0, 0, w, h)
    const bins = new Float32Array(w * h)
    let max = 0
    for (const { x, y } of points) {
      const cx = Math.round(x * w),
        cy = Math.round(y * h)
      for (let j = Math.max(0, cy - 32); j < Math.min(h, cy + 33); j++)
        for (let i = Math.max(0, cx - 32); i < Math.min(w, cx + 33); i++) {
          bins[j * w + i] += Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / 220)
          max = Math.max(max, bins[j * w + i])
        }
    }
    const frame = ctx.createImageData(w, h)
    bins.forEach((n, i) => {
      if (!n) return
      const v = Math.sqrt(n / max)
      frame.data.set([255, 235 * (1 - v), 0, 230 * v], i * 4)
    })
    ctx.putImageData(frame, 0, 0)
  }, [points])
  return (
    <canvas
      ref={canvas}
      width={600}
      height={400}
      aria-label="タップ位置の密度"
      className="density"
    />
  )
}

export function Snapshot({ read, path, ...props }) {
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    setImage('')
    setError(false)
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
    <Skeleton variant="rounded" height={200} aria-label="画像を読み込み中" />
  )
}

function Question({ work: w, send, read, act: submit }) {
  const clock = useRef({ visible: 0, engaged: 0 })
  useEffect(() => {
    let tick = performance.now(),
      last = tick,
      shown = !document.hidden
    function count() {
      const time = performance.now()
      const delta = Math.min(time - tick, 2000)
      if (shown) {
        clock.current.visible += delta
        clock.current.engaged += Math.max(
          0,
          Math.min(delta, last + 60000 - tick),
        )
      }
      shown = !document.hidden
      tick = time
    }
    function activity() {
      count()
      last = performance.now()
    }
    clock.current.count = count
    const timer = setInterval(count, 1000)
    document.addEventListener('visibilitychange', count)
    window.addEventListener('pointerdown', activity)
    window.addEventListener('keydown', activity)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', count)
      window.removeEventListener('pointerdown', activity)
      window.removeEventListener('keydown', activity)
    }
  }, [])
  async function act(work, op, extra = {}) {
    const c = clock.current
    c.count()
    const visible = c.visible,
      engaged = c.engaged
    if (
      await submit(work, op, {
        ...extra,
        visible: visible / 1000,
        engaged: engaged / 1000,
      })
    ) {
      c.visible -= visible
      c.engaged -= engaged
    }
  }
  const [report, setReport] = useState(false)
  const [point, setPoint] = useState(null)
  const steps = [
    '危険箇所',
    '理由',
    ...(w.ask_confidence ? ['自信度'] : []),
    w.purpose === 'learn' ? '解説' : '確認',
  ]
  const answered = w.recorded || w.correct !== undefined
  return (
    <section className="question">
      <LinearProgress
        aria-label="課題の進み具合"
        variant="determinate"
        value={
          w.review
            ? answered
              ? 100
              : 0
            : (100 * (w.index - (answered ? 0 : 1))) / w.total
        }
      />
      <h3>
        {w.title}　{w.review ? '復習' : w.index + ' / ' + w.total + ' 問'}
      </h3>
      {!report && (
        <Steps
          labels={steps}
          current={
            answered
              ? steps.length - 1
              : w.needs_confidence
                ? 2
                : w.choices
                  ? 1
                  : 0
          }
        />
      )}
      {w.hint && <p>前回の解説　{w.hint}</p>}
      <h2 aria-live="polite">
        {!report && !w.recorded && answered && w.choice === w.correct && (
          <Done color="success" />
        )}
        {report
          ? 'ほかの危険箇所を選択'
          : answered
            ? w.recorded
              ? '回答を記録しました'
              : w.choice === w.correct
                ? '理由は正解です'
                : '理由を確認しましょう'
            : w.needs_confidence
              ? '選んだ理由にどのくらい自信がありますか？'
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
        boxes={w.boxes}
        points={report ? (point ? [point] : []) : w.marker ? [w.marker] : []}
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
              {!w.recorded && (
                <>
                  <p>正しい理由　{w.choices[w.correct]}</p>
                  <p>{w.explanation}</p>
                </>
              )}
              <button className="go" onClick={() => act(w, 'next')}>
                {w.review
                  ? '復習を終える'
                  : w.index === w.total
                    ? '課題を提出する'
                    : '次の問題'}
              </button>
            </>
          ) : w.needs_confidence ? (
            ['自信がある', '少し自信がある', '自信がない'].map((label, i) => (
              <button
                className="choice"
                key={label}
                onClick={() =>
                  act(w, 'confidence', {
                    confidence: ['high', 'medium', 'low'][i],
                  })
                }
              >
                {label}
              </button>
            ))
          ) : (
            w.choices?.map((s, i) => (
              <button
                className="choice"
                key={i}
                onClick={() => act(w, 'reason', { choice: i })}
              >
                <b aria-hidden="true">{i ? 'B' : 'A'}</b>
                <span>{s}</span>
              </button>
            ))
          )}
          <div className="secondary-actions">
            <button onClick={() => setReport(true)}>ほかの危険を報告</button>
            <button onClick={() => act(w, 'pause')}>中断する</button>
          </div>
        </>
      )}
    </section>
  )
}

function Student({ data, send, read }) {
  const [tab, setTab] = useState(0)
  const [receipt, finish] = useState(null)
  const pending = data.works
    .filter((w) => !w.completed)
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due))
  const completed = data.works.filter((w) => w.completed)
  const shown = [
    pending,
    completed.filter((w) => w.status !== 'done' || w.reviews.length),
    completed,
  ][tab]
  const [current, setCurrent] = useState(null)
  const work = data.works.find((w) => w.id === current && w.status === 'active')
  const act = async (w, op, extra = {}) => {
    if (await send('/work/' + w.id, { version: w.version, op, ...extra })) {
      setCurrent(w.id)
      if (op === 'next' && (w.review || w.index === w.total)) finish(w)
      if (op === 'pause' && w.review) setTab(1)
      if (['start', 'resume', 'review', 'next', 'pause'].includes(op))
        window.scrollTo(0, 0)
      return true
    }
    return false
  }
  if (
    receipt &&
    data.works.some((w) => w.id === receipt.id && w.status === 'done')
  )
    return (
      <section className="empty" role="status">
        <Done />
        <h2>{receipt.review ? '復習が終わりました' : '課題を提出しました'}</h2>
        <p>{receipt.title}</p>
        <button
          className="go"
          onClick={() => {
            finish(null)
            setCurrent(null)
            setTab(0)
          }}
        >
          ホームに戻る
        </button>
      </section>
    )
  if (work)
    return (
      <Question
        key={work.id + '-' + work.item + '-' + work.review}
        work={work}
        send={send}
        read={read}
        act={act}
      />
    )
  return (
    <>
      <div className="student-view">
        <StudyNav tab={tab} onChange={setTab} />
        <div className="intro">
          <span>
            {data.group}　{data.name} さん
          </span>
          <h2>{['取り組む課題', 'もう一度解いてみよう', '学習記録'][tab]}</h2>
          <span>
            {tab === 0
              ? '残り ' + pending.length + ' 件'
              : tab === 1
                ? '復習できる課題 ' + shown.length + ' 件'
                : '完了した課題 ' + completed.length + ' 件'}
          </span>
          {tab === 0 && data.works.length > 0 && (
            <LinearProgress
              aria-label="課題の完了率"
              variant="determinate"
              value={(100 * completed.length) / data.works.length}
            />
          )}
        </div>
        {!shown.length && (
          <section className="empty">
            <Done />
            <p>
              {
                [
                  data.works.length
                    ? 'すべての課題が完了しました。'
                    : '配信された課題はありません。',
                  '復習が必要な課題はありません。',
                  '完了した課題はここに表示されます。',
                ][tab]
              }
            </p>
          </section>
        )}
        <div className={tab === 0 ? 'cards upcoming' : 'cards'}>
          {shown.map((w) => (
            <section key={w.id}>
              <Chip
                size="small"
                color={w.completed ? 'success' : 'primary'}
                variant="outlined"
                label={
                  w.completed && w.status !== 'done'
                    ? '提出済み・復習' + states[w.status]
                    : states[w.status]
                }
              />
              <h3>
                {w.title}　
                {w.purpose === 'pre'
                  ? '事前評価'
                  : w.purpose === 'post'
                    ? '事後評価'
                    : ''}
              </h3>
              <p>
                期限 {date(w.due)} ／ 全{w.total}問
              </p>
              {!w.completed && Date.parse(w.due) < Date.now() && (
                <Chip color="warning" label="⚠ 期限超過" />
              )}
              {data.plans.find((p) => p.work === w.id)?.scheduled && (
                <p>
                  予定 {date(data.plans.find((p) => p.work === w.id).scheduled)}
                </p>
              )}
              {w.options?.length > 1 && (
                <details>
                  <summary>最初に解く問題を選ぶ</summary>
                  <div className="scene-list">
                    {w.options.map((item, i) => (
                      <div key={item}>
                        <Snapshot
                          read={read}
                          path={'/work/' + w.id + '/preview/' + item}
                        />
                        <button onClick={() => act(w, 'start', { item })}>
                          {w.captions?.[item] || '作業場面 ' + (i + 1)}
                          から始める
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              {w.completed && (
                <>
                  <p>
                    初回の箇所正解 {w.first} / {w.total}　理由正解 {w.score} /{' '}
                    {w.total}
                  </p>
                  {w.status === 'done' &&
                    w.reviews.map((item) => (
                      <button
                        key={item}
                        onClick={() => act(w, 'review', { item })}
                      >
                        教材 #{item} を復習
                      </button>
                    ))}
                </>
              )}
              {w.status !== 'done' && (
                <button
                  className="go"
                  onClick={() =>
                    w.status === 'active'
                      ? setCurrent(w.id)
                      : act(w, w.status === 'new' ? 'start' : 'resume')
                  }
                >
                  {w.completed
                    ? '復習を再開'
                    : w.status === 'new'
                      ? '学習を始める'
                      : '続きから'}
                </button>
              )}
            </section>
          ))}
        </div>
        {tab === 0 && (
          <details>
            <summary>学習計画　{data.plan}</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send('/plan', {
                  body: e.target.plan.value,
                  work: +e.target.task.value || null,
                  scheduled: e.target.when.value
                    ? new Date(e.target.when.value).toISOString()
                    : null,
                })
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
              <select aria-label="計画の対象" name="task">
                <option value="">共通計画</option>
                {data.works
                  .filter((w) => w.status === 'new')
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.title}
                    </option>
                  ))}
              </select>
              <input name="when" aria-label="開始予定" type="datetime-local" />
              <button>計画を保存</button>
            </form>
            {data.plans.map((p, i) => (
              <p key={i}>
                {date(p.at)}　
                {data.works.find((w) => w.id === p.work)?.title || '共通'} ／{' '}
                {p.body} {p.scheduled && '予定 ' + date(p.scheduled)}
              </p>
            ))}
          </details>
        )}
      </div>
    </>
  )
}

const studentAccount = (key) => {
  const headers = { Authorization: 'Bearer ' + key }
  return {
    teacher: false,
    headers,
    read: (path) => apiRequest('/study' + path, { headers }),
  }
}
export default function StudyPage({ standalone, connected }) {
  useEffect(() => {
    if (standalone !== 'student') return
    const key = sessionStorage.getItem('study-code')
    if (!key) return
    let live = true
    const a = studentAccount(key)
    setBusy(true)
    a.read('/me')
      .then((d) => {
        if (live) {
          setData(d)
          setAccount(a)
        }
      })
      .catch(() => {
        if (live) sessionStorage.removeItem('study-code')
      })
      .finally(() => {
        if (live) setBusy(false)
      })
    return () => {
      live = false
    }
  }, [standalone])
  const [account, setAccount] = useState(null)
  const [data, setData] = useState(null)
  const [message, setMessage] = useState('')
  const [stale, setStale] = useState('')
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  async function run(fn) {
    if (busy || sending.current) return false
    sending.current = true
    setBusy(true)
    setMessage('')
    try {
      await fn()
      return true
    } catch (e) {
      setMessage(e.message)
      return false
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  function load(a) {
    return a.read(a.teacher ? '/teacher/dashboard' : '/me').then((value) => {
      if (!value) throw Error('取得できませんでした')
      setData(value)
      setStale('')
    })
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
      if (standalone === 'student' && form.remember?.checked)
        sessionStorage.setItem('study-code', form.keycode.value.trim())
      setAccount(a)
    })
  }
  function send(path, body) {
    if (stale) return Promise.resolve(false)
    return run(async () => {
      try {
        await apiRequest('/study' + path, {
          method: 'POST',
          headers: account.headers,
          body: JSON.stringify(body),
        })
      } catch (error) {
        if (
          error instanceof TypeError ||
          error.status >= 500 ||
          error.status === 409
        )
          setStale(
            '送信結果を確認してください。再送せず、最新の状態を読み込みます。',
          )
        throw error
      }
      try {
        await load(account)
      } catch {
        setStale('保存済みです。画面の更新に失敗しました。')
        return
      }
      if (!path.startsWith('/work/') || path.endsWith('/report'))
        setMessage('保存しました')
    })
  }
  async function download(zip = false) {
    const res = await fetch(
      apiResourceUrl(
        '/study/teacher/' +
          (zip === 'anon'
            ? 'anonymous.zip'
            : zip === 'data'
              ? 'analysis.zip'
              : zip
                ? 'reports.zip'
                : 'export'),
      ),
      {
        headers: account.headers,
      },
    )
    if (!res.ok) throw Error('出力できません')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await res.blob())
    link.download =
      zip === 'anon'
        ? 'anonymous.zip'
        : zip === 'data'
          ? 'analysis.zip'
          : zip
            ? 'reports.zip'
            : 'study.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <div className={standalone ? 'study standalone' : 'study'}>
      <div className="study-bar">
        <h2>
          <Shield color="primary" />{' '}
          {standalone === 'teacher' ? '教員モード' : '安全学習'}
        </h2>
        {connected && (
          <a
            href="index.html"
            onClick={() => sessionStorage.removeItem('study-code')}
          >
            モード選択
          </a>
        )}
        {standalone && <ModeButton />}
        {account && (
          <>
            <Tooltip title="再読み込み">
              <IconButton
                aria-label="再読み込み"
                disabled={busy}
                onClick={() => run(() => load(account))}
              >
                <Refresh />
              </IconButton>
            </Tooltip>
            <Tooltip title="ログアウト">
              <IconButton
                aria-label="ログアウト"
                disabled={busy}
                onClick={() => {
                  sessionStorage.removeItem('study-code')
                  setStale('')
                  setAccount(null)
                  setData(null)
                  setMessage('')
                }}
              >
                <Logout />
              </IconButton>
            </Tooltip>
          </>
        )}
      </div>
      <div className="network">
        {busy && <LinearProgress aria-label="通信中" />}
      </div>
      <Snackbar
        key={message}
        open={!!message}
        autoHideDuration={message === '保存しました' ? 2000 : 6500}
        onClose={() => setMessage('')}
        message={message}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      />
      {stale && (
        <section role="alert">
          {stale}
          <button disabled={busy} onClick={() => run(() => load(account))}>
            最新の状態を読み込む
          </button>
        </section>
      )}
      <fieldset disabled={busy || !!stale}>
        {!account ? (
          <section className="login-card">
            <div className="login-art">
              <Shield />
              <h3>
                {standalone === 'teacher'
                  ? '教員ログイン'
                  : standalone === 'student'
                    ? '生徒ログイン'
                    : '安全学習を始める'}
              </h3>
              <span>
                {standalone === 'teacher'
                  ? '教材の確認・課題の配信・学習状況の確認'
                  : '写真を見て、危険なところを探してみよう。'}
              </span>
            </div>
            <div>
              <h3>
                {standalone === 'student'
                  ? '学習コード'
                  : standalone === 'teacher'
                    ? '教員キー'
                    : 'アカウント'}
              </h3>
              <p>
                模擬データ用です。氏名などの個人情報を入力しないでください。
              </p>
              <form onSubmit={login}>
                <select
                  name="roleType"
                  defaultValue={
                    standalone === 'teacher' ? 'teacher' : 'student'
                  }
                  hidden={!!standalone}
                  disabled={!!standalone}
                  aria-label="利用者"
                >
                  <option value="student">生徒</option>
                  <option value="teacher">教員</option>
                </select>
                <input
                  name="keycode"
                  type="password"
                  autoComplete="off"
                  required
                  aria-label="ログインコード"
                  placeholder={
                    standalone ? 'コードを入力' : '学習コード または 教員キー'
                  }
                />
                {standalone === 'student' && (
                  <label>
                    <input name="remember" type="checkbox" />
                    このタブの再読込時に復元
                  </label>
                )}
                <button className="go">
                  <Login />
                  ログイン
                </button>
              </form>
            </div>
          </section>
        ) : account.teacher ? (
          <Teacher
            connected={connected}
            download={(zip) => run(() => download(zip))}
            data={data}
            read={account.read}
            send={send}
          />
        ) : (
          <Student data={data} read={account.read} send={send} />
        )}
      </fieldset>
    </div>
  )
}
