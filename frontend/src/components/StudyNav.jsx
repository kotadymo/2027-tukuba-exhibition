import { ButtonBase } from '@mui/material'
import Home from '@mui/icons-material/HomeOutlined'
import Review from '@mui/icons-material/ReplayRounded'
import History from '@mui/icons-material/HistoryRounded'
import Gallery from '@mui/icons-material/PhotoLibraryOutlined'
import Send from '@mui/icons-material/SendOutlined'
import Report from '@mui/icons-material/FlagOutlined'
import Chart from '@mui/icons-material/InsightsRounded'

const student = [
  ['ホーム', Home],
  ['復習', Review],
  ['学習記録', History],
]
const teacher = [
  ['ホーム', Home],
  ['教材管理', Gallery],
  ['課題管理', Send],
  ['学習状況', Chart],
  ['授業・KYT', Report],
]
export default function StudyNav({ tab, onChange, staff = false }) {
  return (
    <nav
      className={staff ? 'staff-nav' : 'learner-nav'}
      aria-label={staff ? '教員メニュー' : '生徒メニュー'}
    >
      {(staff ? teacher : student).map(([label, Icon], i) => (
        <ButtonBase
          key={label}
          aria-current={i === tab ? 'page' : undefined}
          onClick={() => {
            onChange(i)
            window.scrollTo(0, 0)
          }}
        >
          <Icon />
          {label}
        </ButtonBase>
      ))}
    </nav>
  )
}
