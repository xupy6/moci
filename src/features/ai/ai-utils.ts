import type { AIAction } from '../../lib/types'

export interface AIChip {
  action: Exclude<AIAction, 'ask'>
  label: string
}

export const AI_CHIPS: AIChip[] = [
  { action: 'explain', label: '秒懂' },
  { action: 'translate', label: '翻译' },
  { action: 'roots', label: '词根' },
  { action: 'examples', label: '例句' },
  { action: 'confuse', label: '辨析' },
  { action: 'exam', label: '考点' },
  { action: 'memory', label: '记忆' },
]
