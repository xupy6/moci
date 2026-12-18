import { Fragment, cloneElement, isValidElement, useMemo } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export type PickWord = (word: string) => void

/**
 * One pass that finds either a URL / e-mail / domain (never clickable) or an
 * English word (clickable when it has at least two letters).
 */
const TEXT_OR_URL =
  /(?:https?:\/\/|www\.)[^\s<>()]+|(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:\/[^\s<>()]*)?|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[A-Za-z]+(?:['’\-][A-Za-z]+)*/g
const WORD_ONLY = /^[A-Za-z]+(?:['’\-][A-Za-z]+)*$/

function tokenize(text: string, onPickWord: PickWord, keyPrefix: string): ReactNode[] {
  const pattern = new RegExp(TEXT_OR_URL.source, 'g')
  const nodes: ReactNode[] = []
  let last = 0
  let index = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    if (WORD_ONLY.test(token) && token.replace(/[^A-Za-z]/g, '').length >= 2) {
      nodes.push(
        <button
          key={`${keyPrefix}-${index++}`}
          type="button"
          className="ai-word"
          data-word={token}
          aria-label={`查词：${token}`}
          onClick={(event) => {
            event.stopPropagation()
            const selected = window.getSelection()?.toString()
            if (selected && selected.trim()) return
            onPickWord(token)
          }}
        >
          {token}
        </button>,
      )
    } else {
      nodes.push(token)
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

const INLINE_TAGS = new Set(['strong', 'em', 'del', 'span', 'b', 'i', 'mark', 'sup', 'sub'])

/**
 * Walks the inline children of one block and turns words into buttons.
 * Links, inline code and images are left untouched, so URLs and code never
 * become clickable dictionary entries.
 */
function processInline(
  children: ReactNode,
  onPickWord: PickWord,
  inlineComponents: ReadonlySet<unknown>,
): ReactNode {
  if (typeof children === 'string') return tokenize(children, onPickWord, 'w')
  if (typeof children === 'number') return String(children)
  if (Array.isArray(children)) {
    return children.map((child, index) => (
      <Fragment key={`i-${index}`}>{processInline(child, onPickWord, inlineComponents)}</Fragment>
    ))
  }
  if (!isValidElement<{ children?: ReactNode }>(children)) return children
  const { type, props } = children
  const childNodes = props.children
  if (childNodes === undefined || childNodes === null) return children
  if (typeof type === 'string') {
    if (!INLINE_TAGS.has(type)) return children
    return cloneElement(children, undefined, processInline(childNodes, onPickWord, inlineComponents))
  }
  if (inlineComponents.has(type)) {
    return cloneElement(children, undefined, processInline(childNodes, onPickWord, inlineComponents))
  }
  return children
}

function safeUrl(url: string): string {
  const trimmed = url.trim()
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : ''
}

function createComponents(onPickWord: PickWord): Components {
  function Strong({ children }: { children?: ReactNode }) {
    return <strong>{children}</strong>
  }
  function Emphasis({ children }: { children?: ReactNode }) {
    return <em>{children}</em>
  }
  function Deleted({ children }: { children?: ReactNode }) {
    return <del>{children}</del>
  }

  const inlineComponents = new Set<unknown>([Strong, Emphasis, Deleted])
  const process = (children: ReactNode) => processInline(children, onPickWord, inlineComponents)

  function Paragraph({ children }: { children?: ReactNode }) {
    return <p>{process(children)}</p>
  }
  function ListItem({ children }: { children?: ReactNode }) {
    return <li>{process(children)}</li>
  }
  function Heading1({ children }: { children?: ReactNode }) {
    return <h1>{process(children)}</h1>
  }
  function Heading2({ children }: { children?: ReactNode }) {
    return <h2>{process(children)}</h2>
  }
  function Heading3({ children }: { children?: ReactNode }) {
    return <h3>{process(children)}</h3>
  }
  function Heading4({ children }: { children?: ReactNode }) {
    return <h4>{process(children)}</h4>
  }
  function Blockquote({ children }: { children?: ReactNode }) {
    return <blockquote>{process(children)}</blockquote>
  }
  function Table({ children }: { children?: ReactNode }) {
    return (
      <div className="ai-md-table">
        <table>{children}</table>
      </div>
    )
  }
  function TableCell({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
    return <td style={style}>{process(children)}</td>
  }
  function TableHeaderCell({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
    return <th style={style}>{process(children)}</th>
  }
  function Link({ href, title, children }: { href?: string; title?: string; children?: ReactNode }) {
    if (!href) return <span className="ai-link-plain">{children}</span>
    return (
      <a href={href} title={title} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    )
  }

  return {
    p: Paragraph,
    li: ListItem,
    h1: Heading1,
    h2: Heading2,
    h3: Heading3,
    h4: Heading4,
    blockquote: Blockquote,
    strong: Strong,
    em: Emphasis,
    del: Deleted,
    table: Table,
    td: TableCell,
    th: TableHeaderCell,
    a: Link,
  }
}

const REMARK_PLUGINS = [remarkGfm]

interface AiMarkdownProps {
  content: string
  onPickWord: PickWord
}

/**
 * AI answers are Markdown only: raw HTML is skipped, links open in a new tab,
 * and English words become buttons that ask the assistant about that word.
 */
export function AiMarkdown({ content, onPickWord }: AiMarkdownProps) {
  // Keep component identities stable while tokens stream in, so existing word
  // buttons are reconciled instead of remounted on every delta.
  const components = useMemo(() => createComponents(onPickWord), [onPickWord])
  return (
    <div className="ai-md">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        skipHtml
        urlTransform={safeUrl}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
