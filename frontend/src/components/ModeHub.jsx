import { ButtonBase } from '@mui/material'
import { ModeButton } from '../design/Controls.jsx'
import Live from '@mui/icons-material/LiveTvRounded'
import School from '@mui/icons-material/SchoolOutlined'
import Class from '@mui/icons-material/CoPresentRounded'
import Settings from '@mui/icons-material/TuneRounded'
import Arrow from '@mui/icons-material/ArrowForwardRounded'
import './Workflow.css'

const entries = [
  [
    'teacher',
    Class,
    '教員',
    '教材を作り、課題を配信する',
    '学習状況の確認・授業でのKYT',
  ],
  [
    'student',
    School,
    '生徒',
    '今日の課題に取り組む',
    '危険箇所の選択・復習・学習記録',
  ],
  [
    'exhibit',
    Live,
    '展示',
    '映像とクイズで体験する',
    'ライブ検知・クイズ・イラスト',
  ],
  [
    'admin',
    Settings,
    '管理',
    '映像とAIを設定する',
    '動画登録・モデル・判定ルール・履歴',
  ],
]
export default function ModeHub() {
  return (
    <main className="mode-hub">
      <header>
        <strong>技術科　／　安全学習</strong>
        <ModeButton />
      </header>
      <h1>何をしますか？</h1>
      <p>目的に合わせてモードを選んでください。</p>
      <div>
        {entries.map(([mode, Icon, title, action, detail]) => (
          <ButtonBase
            className="mode-tile"
            component="a"
            key={mode}
            href={'?mode=' + mode}
          >
            <Icon />
            <span>
              <b>{title}モード</b>
              <strong>{action}</strong>
              <small>{detail}</small>
            </span>
            <Arrow />
          </ButtonBase>
        ))}
      </div>
    </main>
  )
}
