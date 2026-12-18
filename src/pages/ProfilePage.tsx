import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  BookOpen,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  LockKeyhole,
  LogIn,
  Monitor,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { fetchAIStatus } from '../lib/api'
import { formatCount } from '../lib/date'
import { ORDER_LABEL } from '../lib/shuffle'
import { DAILY_GOALS } from '../lib/storage'
import type { AIStatus, ThemeSetting } from '../lib/types'
import { useApp } from '../state/AppContext'
import { useToast } from '../state/ToastContext'
import '../styles/profile.css'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type Dialog = null | 'legal' | 'reset'

const THEME_OPTIONS: { value: ThemeSetting; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '日间', icon: Sun },
  { value: 'dark', label: '夜间', icon: Moon },
]

export function ProfilePage() {
  const {
    settings,
    setSettings,
    prefs,
    bookById,
    today,
    todayGoal,
    todayStudied,
    total,
    streak,
    days,
    exportState,
    importState,
    resetProgress,
  } = useApp()
  const { toast } = useToast()

  const [dialog, setDialog] = useState<Dialog>(null)
  const [legalText, setLegalText] = useState<string | null>(null)
  const [legalLoading, setLegalLoading] = useState(false)
  const [legalError, setLegalError] = useState<string | null>(null)
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null)
  const [aiChecking, setAiChecking] = useState(true)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [standalone, setStandalone] = useState(false)
  const [uploading, setUploading] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  const currentBook = bookById[settings.selectedBookId]
  const currentPrefs = prefs[settings.selectedBookId]
  const totalSeconds = useMemo(
    () => Object.values(days).reduce((sum, day) => sum + (day.seconds || 0), 0),
    [days],
  )
  const focusText = useMemo(() => {
    if (totalSeconds <= 0) return '—'
    const minutes = Math.max(1, Math.round(totalSeconds / 60))
    return minutes < 60 ? `${minutes} 分` : `${(minutes / 60).toFixed(minutes >= 600 ? 0 : 1)} 时`
  }, [totalSeconds])
  const goalOptions = useMemo(
    () => Array.from(new Set([...DAILY_GOALS, settings.dailyGoal])).sort((a, b) => a - b),
    [settings.dailyGoal],
  )

  const checkAI = useCallback(async () => {
    setAiChecking(true)
    try {
      setAiStatus(await fetchAIStatus())
    } finally {
      setAiChecking(false)
    }
  }, [])

  useEffect(() => {
    void checkAI()
  }, [checkAI])

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)')
    const update = () =>
      setStandalone(
        media.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
      )
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  useEffect(() => {
    if (dialog !== 'legal' || legalText) return
    let alive = true
    setLegalLoading(true)
    setLegalError(null)
    fetch(`${import.meta.env.BASE_URL}legal/THIRD_PARTY_NOTICES.md`, { cache: 'no-cache' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`请求失败（${response.status}）`)
        return response.text()
      })
      .then((text) => {
        if (alive) setLegalText(text)
      })
      .catch(() => {
        if (alive) setLegalError('没能加载许可说明。')
      })
      .finally(() => {
        if (alive) setLegalLoading(false)
      })
    return () => {
      alive = false
    }
  }, [dialog, legalText])

  useEffect(() => {
    if (!dialog) return
    previousFocusRef.current = document.activeElement as HTMLElement | null
    document.body.classList.add('no-scroll')
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDialog(null)
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (focusables.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || active === root || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 40)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('no-scroll')
      previousFocusRef.current?.focus?.()
    }
  }, [dialog])

  const handleInstall = async () => {
    if (standalone) {
      toast('已在 App 中运行。')
      return
    }
    if (installPrompt) {
      try {
        await installPrompt.prompt()
        const choice = await installPrompt.userChoice
        setInstallPrompt(null)
        toast(choice.outcome === 'accepted' ? '已添加到主屏幕。' : '可稍后在浏览器菜单中安装。')
      } catch {
        toast('安装未完成。', { tone: 'error' })
      }
      return
    }
    toast('在浏览器菜单里选择「安装应用」。')
  }

  const handleExport = () => {
    try {
      const blob = new Blob([exportState()], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `moci-backup-${today}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast('已导出。')
    } catch {
      toast('导出失败。', { tone: 'error' })
    }
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      if (file.size > 4 * 1024 * 1024) {
        toast('文件过大。', { tone: 'error' })
        return
      }
      const result = importState(await file.text())
      toast(result.ok ? '已恢复。' : result.message || '导入失败。', {
        tone: result.ok ? 'default' : 'error',
      })
    } catch {
      toast('读取失败。', { tone: 'error' })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleReset = () => {
    resetProgress()
    setDialog(null)
    toast('已清空。')
  }

  const aiState = aiChecking
    ? { label: '检查中', tone: 'checking', detail: '正在检查' }
    : !aiStatus
      ? { label: '未连接', tone: 'offline', detail: '未获取到状态' }
      : !aiStatus.reachable
        ? { label: '未连接', tone: 'offline', detail: '服务未启动' }
        : aiStatus.configured
          ? {
              label: 'AI 在线',
              tone: 'online',
              detail: `${aiStatus.provider}${aiStatus.model ? ` / ${aiStatus.model}` : ''}`,
            }
          : { label: '离线词典', tone: 'offline', detail: '服务端未配置 AI' }

  return (
    <div className="profile-page">
      <header className="profile-head">
        <div className="profile-head-copy">
          <p className="eyebrow">我的</p>
          <h1 className="page-title">自己的节奏。</h1>
        </div>
        <div className="profile-head-mark" aria-hidden="true">
          m
        </div>
      </header>

      <div className="profile-cols">
        <div className="profile-col">
          <section className="profile-card profile-id-card glass" aria-label="学习概览">
            <div className="profile-id-top">
              <span className="profile-avatar" aria-hidden="true">
                m
              </span>
              <div className="profile-id-copy">
                <div className="profile-name-row">
                  <h2 className="profile-name">访客</h2>
                  <span className="tag">本机</span>
                </div>
                <p className="profile-id-meta">
                  今日 {todayStudied} / {todayGoal}
                </p>
              </div>
            </div>
            <div className="profile-today-bar" aria-hidden="true">
              <span style={{ width: `${todayGoal > 0 ? Math.min(100, Math.round((todayStudied / todayGoal) * 100)) : 0}%` }} />
            </div>
            <div className="profile-stats">
              <div>
                <strong className="serif-num">{formatCount(total.studied)}</strong>
                <span>已学</span>
              </div>
              <div>
                <strong className="serif-num">{formatCount(total.mastered)}</strong>
                <span>已掌握</span>
              </div>
              <div>
                <strong className="serif-num">{streak}</strong>
                <span>连续</span>
              </div>
              <div>
                <strong className="serif-num">{focusText}</strong>
                <span>时长</span>
              </div>
            </div>
            {currentBook && currentPrefs && (
              <Link className="profile-plan" to={`/library/${currentBook.id}`}>
                <span className="profile-plan-value">
                  {currentBook.name} · {currentPrefs.scope === 'selected' ? '精选' : '全部'} ·{' '}
                  {ORDER_LABEL[currentPrefs.order]}
                </span>
                <ChevronRight aria-hidden="true" />
              </Link>
            )}
          </section>

          <section className="profile-sync-card" aria-labelledby="profile-sync-title">
            <div className="profile-sync-art" aria-hidden="true">
              m
            </div>
            <h2 id="profile-sync-title" className="profile-sync-title">
              登录与同步
            </h2>
            <button className="profile-sync-btn" type="button" onClick={() => toast('登录与同步即将上线。')}>
              <LogIn aria-hidden="true" />
              登录
              <span className="profile-soon">即将上线</span>
            </button>
          </section>

          <section className="profile-card" aria-labelledby="profile-learning-title">
            <div className="profile-card-head">
              <div className="profile-title-wrap">
                <span className="profile-card-icon" aria-hidden="true">
                  <BookOpen />
                </span>
                <h2 id="profile-learning-title" className="profile-card-title">
                  学习节奏
                </h2>
              </div>
            </div>
            <div className="profile-block">
              <span className="profile-row-title">每日目标</span>
              <div className="segmented profile-goal-seg" role="group" aria-label="每日目标">
                {goalOptions.map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    aria-pressed={settings.dailyGoal === goal}
                    onClick={() => setSettings({ dailyGoal: goal })}
                  >
                    {goal}
                  </button>
                ))}
              </div>
            </div>
            <div className="profile-row-line" />
            <div className="profile-row">
              <span className="profile-row-title">自动发音</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoSpeak}
                aria-label="自动发音"
                className={`profile-switch ${settings.autoSpeak ? 'is-on' : ''}`}
                onClick={() => setSettings({ autoSpeak: !settings.autoSpeak })}
              >
                <span />
              </button>
            </div>
          </section>

          <section className="profile-card" aria-labelledby="profile-appearance-title">
            <div className="profile-card-head">
              <div className="profile-title-wrap">
                <span className="profile-card-icon" aria-hidden="true">
                  {settings.theme === 'dark' ? <Moon /> : settings.theme === 'light' ? <Sun /> : <Monitor />}
                </span>
                <h2 id="profile-appearance-title" className="profile-card-title">
                  外观
                </h2>
              </div>
            </div>
            <div className="segmented profile-theme-seg" role="group" aria-label="外观主题">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={settings.theme === option.value}
                    onClick={() => setSettings({ theme: option.value })}
                  >
                    <Icon aria-hidden="true" />
                    {option.label}
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        <div className="profile-col">
          <section className="profile-card" aria-labelledby="profile-ai-title">
            <div className="profile-card-head">
              <div className="profile-title-wrap">
                <span className="profile-card-icon" aria-hidden="true">
                  <KeyRound />
                </span>
                <h2 id="profile-ai-title" className="profile-card-title">
                  AI 助教
                </h2>
              </div>
              <span className={`profile-ai-badge profile-ai-${aiState.tone}`}>
                <span className="dot" />
                {aiState.label}
              </span>
            </div>
            <div className="profile-ai-line">
              <span>{aiState.detail}</span>
              <button
                type="button"
                className="icon-btn profile-ai-refresh"
                aria-label="重新检查 AI 状态"
                onClick={() => void checkAI()}
              >
                <RefreshCw aria-hidden="true" />
              </button>
            </div>
            <p className="profile-tiny">
              <LockKeyhole aria-hidden="true" />
              Key 仅存服务端
            </p>
          </section>

          <section className="profile-card" aria-labelledby="profile-data-title">
            <div className="profile-card-head">
              <div className="profile-title-wrap">
                <span className="profile-card-icon" aria-hidden="true">
                  <Cloud />
                </span>
                <h2 id="profile-data-title" className="profile-card-title">
                  学习数据
                </h2>
              </div>
            </div>
            <button type="button" className="profile-action-row" onClick={handleExport}>
              <span className="profile-action-icon">
                <Download aria-hidden="true" />
              </span>
              <span className="profile-action-title">导出数据</span>
              <ChevronRight aria-hidden="true" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => void handleImportFile(event.target.files?.[0])}
            />
            <button
              type="button"
              className="profile-action-row"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <span className="profile-action-icon">
                <Upload aria-hidden="true" />
              </span>
              <span className="profile-action-title">{uploading ? '导入中' : '导入数据'}</span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button type="button" className="profile-action-row profile-action-danger" onClick={() => setDialog('reset')}>
              <span className="profile-action-icon">
                <Trash2 aria-hidden="true" />
              </span>
              <span className="profile-action-title">清空数据</span>
              <ChevronRight aria-hidden="true" />
            </button>
          </section>

          <section className="profile-card" aria-labelledby="profile-app-title">
            <div className="profile-card-head">
              <div className="profile-title-wrap">
                <span className="profile-card-icon" aria-hidden="true">
                  <FileText />
                </span>
                <h2 id="profile-app-title" className="profile-card-title">
                  关于
                </h2>
              </div>
              <span className="profile-version">v0.1.0</span>
            </div>
            <button type="button" className="profile-action-row" onClick={() => void handleInstall()}>
              <span className="profile-action-icon">
                <Smartphone aria-hidden="true" />
              </span>
              <span className="profile-action-title">{standalone ? '已在 App 中' : '安装 App'}</span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button type="button" className="profile-action-row" onClick={() => setDialog('legal')}>
              <span className="profile-action-icon">
                <ShieldIcon />
              </span>
              <span className="profile-action-title">关于与许可</span>
              <ChevronRight aria-hidden="true" />
            </button>
            <p className="profile-footer">墨词 MOCI · GPL-3.0-or-later</p>
          </section>
        </div>
      </div>

      {dialog === 'legal' &&
        createPortal(
          <div
            className="sheet-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setDialog(null)
            }}
          >
            <div
              className="sheet-panel profile-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="legal-sheet-title"
              tabIndex={-1}
              ref={dialogRef}
            >
              <div className="sheet-grabber" aria-hidden="true" />
              <div className="profile-sheet-head">
                <h2 id="legal-sheet-title" className="profile-sheet-title">
                  关于与许可
                </h2>
                <button type="button" className="icon-btn" aria-label="关闭" onClick={() => setDialog(null)}>
                  <X aria-hidden="true" />
                </button>
              </div>
              <div className="profile-sheet-meta">
                <span className="tag tag-solid">v0.1.0</span>
                <span className="tag">GPL-3.0-or-later</span>
                <a href="/legal/LICENSE.txt" target="_blank" rel="noreferrer noopener" className="profile-sheet-link">
                  GPL-3.0 全文 <ExternalLink aria-hidden="true" />
                </a>
              </div>
              <div className="profile-sheet-body">
                {legalLoading && (
                  <div className="loading-block">
                    <span className="spinner" aria-hidden="true" />
                  </div>
                )}
                {legalError && (
                  <div className="profile-legal-error">
                    <p>{legalError}</p>
                    <a className="btn btn-secondary btn-sm" href="/legal/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer noopener">
                      打开声明
                    </a>
                  </div>
                )}
                {legalText && (
                  <div className="profile-legal">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ children, href }) => (
                          <a href={href} target="_blank" rel="noreferrer noopener">
                            {children}
                          </a>
                        ),
                      }}
                    >
                      {legalText}
                    </ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {dialog === 'reset' &&
        createPortal(
          <div
            className="sheet-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setDialog(null)
            }}
          >
            <div
              className="profile-confirm sheet-panel"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="reset-title"
              aria-describedby="reset-desc"
              tabIndex={-1}
              ref={dialogRef}
            >
              <div className="profile-confirm-icon" aria-hidden="true">
                <Trash2 />
              </div>
              <h2 id="reset-title" className="profile-confirm-title">
                清空数据？
              </h2>
              <p id="reset-desc" className="profile-confirm-copy">
                已学 {formatCount(total.studied)} 词、连续 {streak} 天和复习计划都会清空，不可撤销。
              </p>
              <div className="profile-confirm-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setDialog(null)}>
                  取消
                </button>
                <button type="button" className="btn profile-danger-btn" onClick={handleReset}>
                  清空
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4.5 6v5.4c0 4.4 3.1 7.6 7.5 9.6 4.4-2 7.5-5.2 7.5-9.6V6L12 3Z" />
      <path d="m8.8 12.1 2.2 2.2 4.2-4.4" />
    </svg>
  )
}
