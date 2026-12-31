import { useState, useEffect } from 'react'
import { apiRequest, uploadFile } from '../services/api.js'
import { Candidates } from './Materials.jsx'
import { isFinished, canReview } from './workflow.js'

export function Steps({ labels, current }) {
  return (
    <ol className="flow-steps">
      {labels.map((label, i) => (
        <li
          key={label}
          aria-current={i === current ? 'step' : undefined}
          className={i < current ? 'passed' : ''}
        >
          <b>{i < current ? '✓' : i + 1}</b>
          {label}
        </li>
      ))}
    </ol>
  )
}

function Video({ selected, select }) {
  const [videos, setVideos] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  useEffect(() => {
    let live = true
    apiRequest('/videos')
      .then((v) => {
        if (live) setVideos(v)
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [])
  async function upload(e) {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    setBusy(true)
    setError('')
    setProgress(0)
    try {
      const v = await uploadFile('/videos', f, setProgress)
      setVideos((prev) => [v, ...prev])
      select(v)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }
  return (
    <section>
      <h3>解析する動画を選ぶ</h3>
      <p>新しいMP4を登録すると、管理画面の再生対象も切り替わります。</p>
      <input
        aria-label="動画を登録"
        type="file"
        accept="video/mp4,.mp4"
        disabled={busy || !videos}
        onChange={upload}
      />
      {progress != null && <progress value={progress} max={100} />}
      {error && <p role="alert">{error}</p>}
      <div className="video-options">
        {videos?.map((v) => (
          <button
            disabled={busy}
            key={v.id}
            aria-pressed={selected?.id === v.id}
            onClick={() => select(v)}
          >
            {v.name}
          </button>
        ))}
      </div>
      {!videos?.length && !error && (
        <p>{videos ? '登録済みの動画はありません。' : '動画を取得中…'}</p>
      )}
    </section>
  )
}

function Inference({ video, job, setJob, back, next }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, refresh] = useState(0)
  const running = job && !isFinished(job)
  useEffect(() => {
    if (!running) return
    let live = true,
      timer
    async function poll() {
      try {
        const value = await apiRequest('/batch-jobs/' + job.id)
        if (live) {
          setJob(value)
          if (!isFinished(value)) timer = setTimeout(poll, 1500)
        }
      } catch (e) {
        if (live) setError(e.message)
      }
    }
    poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [running, job?.id, retry, setJob])
  async function start() {
    setBusy(true)
    setError('')
    try {
      setJob(
        await apiRequest('/batch-jobs', {
          method: 'POST',
          body: JSON.stringify({ video_ids: [video.id] }),
        }),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <h3>{video.name}</h3>
      {!job && (
        <p>
          管理モードで選んだモデルと判定ルールで解析します。ライブ入力・動画再生は先に停止してください。
        </p>
      )}
      {job && (
        <>
          <p role="status">
            解析 #{job.id}　
            {running
              ? '解析中'
              : canReview(job)
                ? job.status === 'completed'
                  ? '完了'
                  : '一部エラー'
                : '解析できませんでした'}
            　検知 {job.total_alerts} 件
          </p>
          <progress max="100" value={job.progress_percent ?? undefined} />
          <p>{job.error_message}</p>
        </>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          {running && (
            <button
              onClick={() => {
                setError('')
                refresh((n) => n + 1)
              }}
            >
              再読み込み
            </button>
          )}
        </p>
      )}
      <div className="flow-actions">
        <button disabled={busy || !!running} onClick={back}>
          戻る
        </button>
        {canReview(job) ? (
          <button className="go" onClick={next}>
            次へ　教材確認
          </button>
        ) : (
          <button className="go" disabled={busy || !!running} onClick={start}>
            {running ? '解析中…' : 'AI解析を開始'}
          </button>
        )}
      </div>
    </section>
  )
}

export function Workflow({ entry, Assign, go, ...props }) {
  const [step, setStep] = useState(entry)
  const [video, selectVideo] = useState(null)
  const [job, setJob] = useState(null)
  const [confirmed, confirm] = useState(null)
  const [sent, setSent] = useState(false)
  const jump = (s) => {
    setStep(s)
    window.scrollTo(0, 0)
  }
  const labels = ['動画選択', 'AI解析', '教材確認', '課題作成', '配信']
  if (sent)
    return (
      <section role="status">
        <h3>課題を配信しました</h3>
        <p>
          {confirmed.group} ／ {confirmed.title}
        </p>
        <button className="go" onClick={() => go('manage')}>
          配信一覧を見る
        </button>
      </section>
    )
  return (
    <>
      <Steps labels={labels.slice(entry)} current={step - entry} />
      {step === 0 && (
        <>
          <Video
            selected={video}
            select={(v) => {
              selectVideo(v)
              setJob(null)
            }}
          />
          <div className="flow-actions">
            <button onClick={() => go('manage')}>戻る</button>
            <button className="go" disabled={!video} onClick={() => jump(1)}>
              次へ　AI解析
            </button>
          </div>
        </>
      )}
      {step === 1 && (
        <Inference
          video={video}
          job={job}
          setJob={setJob}
          back={() => jump(0)}
          next={() => jump(2)}
        />
      )}
      {step === 2 && (
        <>
          <p>
            {job ? '解析 #' + job.id + ' の未確認候補です。' : ''}
            使う画像を承認してください。次の画面では既存の教材も選べます。
          </p>
          <Candidates {...props} jobId={job?.id} />
          <div className="flow-actions">
            <button onClick={() => (entry === 2 ? go('manage') : jump(1))}>
              戻る
            </button>
            <button className="go" onClick={() => jump(3)}>
              次へ　課題作成
            </button>
          </div>
        </>
      )}
      {step >= 2 && (
        <div hidden={step !== 3}>
          <Assign
            {...props}
            review={(values) => {
              confirm(values)
              jump(4)
            }}
            back={() => (entry === 3 ? go('manage') : jump(2))}
            go={go}
          />
        </div>
      )}
      {step === 4 && (
        <section>
          <h3>配信内容の確認</h3>
          <h2>{confirmed.title}</h2>
          <p>
            {confirmed.group}　
            {
              props.data.roster.filter((u) => u.group === confirmed.group)
                .length
            }
            人 ／ 期限 {new Date(confirmed.due).toLocaleString('ja-JP')}
          </p>
          <p>
            {
              { learn: '学習', pre: '事前評価', post: '事後評価' }[
                confirmed.purpose
              ]
            }{' '}
            ／ 自信度 {confirmed.confidence ? 'あり' : 'なし'}　
            {confirmed.cohort}　{confirmed.assistance}
          </p>
          <ol>
            {confirmed.items.map((i) => (
              <li key={i}>
                #{i}　{props.data.materials.find((m) => m.id === i)?.label}　
                {confirmed.captions[i]}
              </li>
            ))}
          </ol>
          <div className="flow-actions">
            <button onClick={() => jump(3)}>戻る</button>
            <button
              className="go"
              onClick={async () => {
                if (await props.send('/teacher/tasks', confirmed)) setSent(true)
              }}
            >
              課題を配信
            </button>
          </div>
        </section>
      )}
    </>
  )
}
