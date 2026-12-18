import type { BookSource } from '../../lib/types'

interface SourceNoteProps {
  sources?: BookSource[]
  className?: string
}

export function SourceNote({ sources, className = '' }: SourceNoteProps) {
  return (
    <p className={`lib-source ${className}`.trim()}>
      词库整理自开源项目{' '}
      <a href="https://github.com/RealKai42/qwerty-learner" target="_blank" rel="noopener noreferrer">
        qwerty-learner
      </a>
      ，仅供学习。
      {sources && sources.length > 0 ? (
        <span className="lib-source-detail">来源：{sources.map((source) => source.name).join('、')}。</span>
      ) : null}
    </p>
  )
}
