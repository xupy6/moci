import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

interface ToastOptions {
  tone?: 'default' | 'error'
  duration?: number
}

interface ToastItem {
  id: number
  message: string
  tone: 'default' | 'error'
}

interface ToastContextValue {
  toast: (message: string, options?: ToastOptions) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const timers = useRef<Map<number, number>>(new Map())

  const toast = useCallback((message: string, options?: ToastOptions) => {
    const id = nextId.current++
    const item: ToastItem = { id, message, tone: options?.tone ?? 'default' }
    setItems((current) => [...current.slice(-2), item])
    const timer = window.setTimeout(
      () => {
        setItems((current) => current.filter((toastItem) => toastItem.id !== id))
        timers.current.delete(id)
      },
      options?.duration ?? 2400,
    )
    timers.current.set(id, timer)
  }, [])

  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast ${item.tone === 'error' ? 'toast-error' : ''}`}>
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast 必须在 ToastProvider 内使用')
  return value
}
