import type { ReactNode } from 'react'

interface ProgressRingProps {
  value: number
  max: number
  size?: number
  stroke?: number
  children?: ReactNode
  className?: string
  label?: string
}

/** Lightweight SVG ring. The label content stays in normal text for screen readers. */
export function ProgressRing({
  value,
  max,
  size = 92,
  stroke = 6,
  children,
  className = '',
  label,
}: ProgressRingProps) {
  const safeMax = max > 0 ? max : 1
  const ratio = Math.min(1, Math.max(0, value / safeMax))
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius

  return (
    <span
      className={`ring ${className}`.trim()}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${value} / ${max}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
        />
      </svg>
      <span className="ring-label">{children}</span>
    </span>
  )
}
