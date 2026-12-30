import { createContext, useContext, useState, useEffect } from 'react'
import { IconButton, Tooltip, useTheme } from '@mui/material'
import Dark from '@mui/icons-material/DarkModeOutlined'
import Light from '@mui/icons-material/LightModeOutlined'
import Expand from '@mui/icons-material/FullscreenRounded'
import Shrink from '@mui/icons-material/FullscreenExitRounded'
export const ModeContext = createContext(null)
export function ModeButton() {
  const toggle = useContext(ModeContext)
  const dark = useTheme().palette.mode === 'dark'
  const label = dark ? 'ライトモードに変更' : 'ダークモードに変更'
  return (
    <Tooltip title={label}>
      <IconButton aria-label={label} onClick={toggle}>
        {dark ? <Light /> : <Dark />}
      </IconButton>
    </Tooltip>
  )
}
export function Fullscreen() {
  const [on, setOn] = useState(!!document.fullscreenElement)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    function sync() {
      setOn(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  if (!document.fullscreenEnabled) return null
  const label = on ? '全画面を終了' : '全画面表示'
  return (
    <>
      <Tooltip title={label}>
        <IconButton
          aria-label={label}
          onClick={async () => {
            try {
              setFailed(false)
              if (on) await document.exitFullscreen()
              else await document.documentElement.requestFullscreen()
            } catch {
              setFailed(true)
            }
          }}
        >
          {on ? <Shrink /> : <Expand />}
        </IconButton>
      </Tooltip>
      {failed && <small role="alert">全画面に切り替えられません</small>}
    </>
  )
}
