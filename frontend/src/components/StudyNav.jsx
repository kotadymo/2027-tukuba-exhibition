import { ButtonBase } from '@mui/material'
import Home from '@mui/icons-material/HomeOutlined'
import Review from '@mui/icons-material/ReplayRounded'
import History from '@mui/icons-material/HistoryRounded'
import Gallery from '@mui/icons-material/PhotoLibraryOutlined'
import Send from '@mui/icons-material/SendOutlined'
import Report from '@mui/icons-material/FlagOutlined'
import Edit from '@mui/icons-material/EditOutlined'
import Chart from '@mui/icons-material/InsightsRounded'
import Settings from '@mui/icons-material/SettingsOutlined'

const student = [
  ['ホーム', Home],
  ['復習', Review],
  ['学習記録', History],
]
const teacher = [
  ['学習状況', Home],
  ['教材確認', Gallery],
  ['登録・配信', Send],
  ['危険報告', Report],
  ['教材・品質', Edit],
  ['推移・支援', Chart],
  ['模擬・管理', Settings],
  ['教材分析', Chart],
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
