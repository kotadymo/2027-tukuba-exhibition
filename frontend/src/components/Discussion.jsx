import { useState } from 'react'
import { Dialog, Button } from '@mui/material'
import { Snapshot } from './StudyPage.jsx'
import { quadrants } from './studyMetrics.js'

const stages = [
  'どこに危険がありますか？',
  'みんなが最初に選んだ位置',
  'タップが集まった場所',
  '教員が設定した正解領域',
  'なぜ危険なのでしょうか？',
  'ほかに寄せられた危険箇所',
]
export default function Discussion({ current, notes, read, projection }) {
  const [step, setStep] = useState(-1)
  const { m, rows } = current
  const { cells, total, highErrors } = quadrants(rows)
  const taps = rows
    .filter((a) => !a.review && a.choice != null && a.taps.length)
    .map((a) => a.taps[0])
  const reports = notes
    .filter((n) => n.item === m.id && n.decision === 'KYT候補')
    .map(({ x, y }) => ({ x, y }))
  const labels = [
    '位置○・理由○',
    '位置○・理由×',
    '位置×・理由○',
    '位置×・理由×',
  ]
  return (
    <>
      {!projection && (
        <>
          <h3>
            初回の位置 × 理由　
            {
              {
                learn: '学習',
                review: '復習専用',
                pre: '事前評価',
                post: '事後評価',
              }[m.purpose]
            }
          </h3>
          <p>
            本課題の回答確定 {total} 件 ／ 自信があって理由を誤った回答{' '}
            {highErrors} 件
          </p>
          {m.purpose === 'learn' && (
            <small>
              学習では位置の正解を確認してから理由を選びます。評価課題とは条件が異なります。
            </small>
          )}
          <div className="matrix">
            {cells.map((count, i) => (
              <div key={i}>
                {labels[i]}
                <strong>
                  {count} 件　
                  {total ? Math.round((count / total) * 100) + '%' : '—'}
                </strong>
                <progress
                  aria-label={labels[i]}
                  value={count}
                  max={total || 1}
                />
              </div>
            ))}
          </div>
        </>
      )}
      <button className="go" onClick={() => setStep(0)}>
        KYT投影を開始
      </button>
      <Dialog
        fullScreen
        open={step >= 0}
        onClose={() => setStep(-1)}
        aria-label="KYT投影"
      >
        {step >= 0 && (
          <div className="study kyt-screen">
            <h2>
              {step + 1} / 6　{stages[step]}
            </h2>
            <Snapshot
              read={read}
              path={'/teacher/image/' + m.id}
              points={step === 1 ? taps : step === 5 ? reports : []}
              heat={step === 2 ? taps : []}
              boxes={step === 3 || step === 4 ? m.boxes : []}
            />
            {step === 4 && (
              <div>
                <strong>{m.label}</strong>
                <p>{m.explanation}</p>
              </div>
            )}
            {step === 5 && (
              <p>
                教員が選んだ報告 {reports.length}{' '}
                件。どんな危険が考えられますか？
              </p>
            )}
            <footer>
              <Button disabled={!step} onClick={() => setStep(step - 1)}>
                戻る
              </Button>
              <Button
                variant="contained"
                onClick={() => setStep((step + 1) % 6)}
              >
                {step === 5 ? '最初に戻る' : '次へ'}
              </Button>
              <Button onClick={() => setStep(-1)}>投影終了</Button>
            </footer>
          </div>
        )}
      </Dialog>
    </>
  )
}
