import { useRef, useState } from 'react'
import {
  Bold,
  Code2,
  Eye,
  Heading2,
  Link2,
  List,
  PenLine,
} from 'lucide-react'
import { MarkdownRenderer } from '@/components/articles/MarkdownRenderer'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface MarkdownEditorProps {
  id?: string
  value: string
  onChange: (nextValue: string) => void
  disabled?: boolean
  error?: string
  placeholder?: string
}

type EditorTab = 'write' | 'preview'

interface ToolbarAction {
  id: string
  label: string
  icon: typeof Heading2
  apply: (
    value: string,
    start: number,
    end: number,
  ) => { nextValue: string; nextStart: number; nextEnd: number }
}

const TOOLBAR_ACTIONS: readonly ToolbarAction[] = [
  {
    id: 'heading',
    label: 'Heading',
    icon: Heading2,
    apply: (value, start, end) => {
      const selected = value.slice(start, end) || 'Section heading'
      const prefix = start > 0 && value[start - 1] !== '\n' ? '\n## ' : '## '
      const insertion = `${prefix}${selected}`
      return {
        nextValue: value.slice(0, start) + insertion + value.slice(end),
        nextStart: start + prefix.length,
        nextEnd: start + insertion.length,
      }
    },
  },
  {
    id: 'bold',
    label: 'Bold',
    icon: Bold,
    apply: (value, start, end) => {
      const selected = value.slice(start, end) || 'bold text'
      const insertion = `**${selected}**`
      return {
        nextValue: value.slice(0, start) + insertion + value.slice(end),
        nextStart: start + 2,
        nextEnd: start + 2 + selected.length,
      }
    },
  },
  {
    id: 'code',
    label: 'Code Block',
    icon: Code2,
    apply: (value, start, end) => {
      const selected = value.slice(start, end) || '// code snippet'
      const leading = start > 0 && value[start - 1] !== '\n' ? '\n' : ''
      const openFence = `${leading}\`\`\`ts\n`
      const closeFence = '\n```'
      const insertion = `${openFence}${selected}${closeFence}`
      return {
        nextValue: value.slice(0, start) + insertion + value.slice(end),
        nextStart: start + openFence.length,
        nextEnd: start + openFence.length + selected.length,
      }
    },
  },
  {
    id: 'link',
    label: 'Link',
    icon: Link2,
    apply: (value, start, end) => {
      const selected = value.slice(start, end) || 'link text'
      const urlPlaceholder = 'https://'
      const insertion = `[${selected}](${urlPlaceholder})`
      return {
        nextValue: value.slice(0, start) + insertion + value.slice(end),
        nextStart: start + selected.length + 3,
        nextEnd: start + selected.length + 3 + urlPlaceholder.length,
      }
    },
  },
  {
    id: 'list',
    label: 'List',
    icon: List,
    apply: (value, start, end) => {
      const selected = value.slice(start, end)
      if (!selected) {
        const prefix = start > 0 && value[start - 1] !== '\n' ? '\n- ' : '- '
        const placeholder = 'List item'
        const insertion = `${prefix}${placeholder}`
        return {
          nextValue: value.slice(0, start) + insertion + value.slice(end),
          nextStart: start + prefix.length,
          nextEnd: start + insertion.length,
        }
      }
      const lines = selected
        .split('\n')
        .map((line) => (line.startsWith('- ') ? line : `- ${line}`))
        .join('\n')
      return {
        nextValue: value.slice(0, start) + lines + value.slice(end),
        nextStart: start,
        nextEnd: start + lines.length,
      }
    },
  },
] as const

export function MarkdownEditor({
  id = 'article-content',
  value,
  onChange,
  disabled = false,
  error,
  placeholder = 'Write documentation in Markdown (GFM tables, fenced code blocks, lists)...',
}: MarkdownEditorProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('write')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const wordCount = value.trim() ? value.trim().split(/\s+/).length : 0

  const handleToolbarClick = (action: ToolbarAction) => {
    if (disabled) return
    const textarea = textareaRef.current
    const start = textarea ? textarea.selectionStart : value.length
    const end = textarea ? textarea.selectionEnd : value.length
    const { nextValue, nextStart, nextEnd } = action.apply(value, start, end)

    onChange(nextValue)
    if (activeTab !== 'write') {
      setActiveTab('write')
    }

    window.requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(nextStart, nextEnd)
    })
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-md border bg-white dark:bg-zinc-950',
        error
          ? 'border-destructive'
          : 'border-zinc-200 dark:border-zinc-800',
      )}
    >
      {/* Top Tabs & Formatting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-900/60">
        <div role="tablist" aria-label="Editor view mode" className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'write'}
            onClick={() => setActiveTab('write')}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors',
              activeTab === 'write'
                ? 'border border-zinc-200 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100',
            )}
          >
            <PenLine className="size-3.5" />
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'preview'}
            onClick={() => setActiveTab('preview')}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors',
              activeTab === 'preview'
                ? 'border border-zinc-200 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100',
            )}
          >
            <Eye className="size-3.5" />
            Preview
          </button>
        </div>

        <div
          aria-label="Markdown formatting toolbar"
          className="flex items-center gap-0.5"
        >
          {TOOLBAR_ACTIONS.map((action) => {
            const Icon = action.icon
            return (
              <Button
                key={action.id}
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={disabled || activeTab === 'preview'}
                onClick={() => handleToolbarClick(action)}
                title={action.label}
                aria-label={action.label}
                className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                <Icon className="size-3.5" />
              </Button>
            )
          })}
        </div>
      </div>

      {/* Write / Preview Pane */}
      {activeTab === 'write' ? (
        <textarea
          ref={textareaRef}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="block min-h-[380px] w-full resize-y bg-white p-3.5 font-mono text-xs leading-6 text-zinc-900 outline-none placeholder:font-sans placeholder:text-sm placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />
      ) : (
        <div className="min-h-[380px] overflow-y-auto p-4 sm:p-5">
          {value.trim() ? (
            <MarkdownRenderer content={value} />
          ) : (
            <p className="py-12 text-center text-xs text-zinc-500">
              Nothing to preview yet. Switch to Write and add Markdown content.
            </p>
          )}
        </div>
      )}

      {/* Footer Status Strip */}
      <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/70 px-3 py-1.5 font-mono text-[11px] text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/40">
        <span>Markdown (GFM)</span>
        <span>
          {wordCount} {wordCount === 1 ? 'word' : 'words'} · {value.length} chars
        </span>
      </div>
    </div>
  )
}
