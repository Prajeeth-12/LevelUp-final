import React, { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Brain, ChevronDown, ChevronRight, Columns2, ExternalLink, FileText, Folder, FolderOpen, FolderPlus, ImagePlus, Link2, List, ListTodo, Maximize2, MoreHorizontal, Network, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pin, Plus, Save, Search, Sparkles, Trash2, X,
} from 'lucide-react'

const extractMarkdownOutline = (md) => {
  if (!md) return []
  const cleaned = md.replace(/^---\s*\n[\s\S]*?\n---\s*\n/, '')
  const out = []
  let inFence = false
  for (const line of cleaned.split('\n')) {
    if (/^```/.test(line.trim())) { inFence = !inFence; continue }
    if (inFence) continue
    const m = line.match(/^(#{1,3})\s+(.+?)\s*$/)
    if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`[\]]/g, '') })
  }
  return out
}

const MiniLocalGraph = ({ activeNote, graphData, onOpenNote, onOpenFullGraph }) => {
  if (!activeNote?.id) {
    return (
      <div className="h-44 rounded-2xl border border-border/70 bg-secondary/20 flex flex-col items-center justify-center text-center px-4 text-[11px] text-muted-foreground">
        <Network className="w-5 h-5 mb-1.5 opacity-50" />
        Save or select a note to see its local connections
      </div>
    )
  }

  const centerNodeId = `note:${activeNote.id}`
  const nodeById = new Map((graphData?.nodes || []).map((n) => [n.id, n]))
  const neighbors = []
  const seen = new Set([centerNodeId])

  for (const lk of graphData?.links || []) {
    const s = typeof lk.source === 'object' ? lk.source?.id : lk.source
    const t = typeof lk.target === 'object' ? lk.target?.id : lk.target
    if (s === centerNodeId && t && !seen.has(t) && nodeById.has(t)) {
      seen.add(t)
      neighbors.push(nodeById.get(t))
    } else if (t === centerNodeId && s && !seen.has(s) && nodeById.has(s)) {
      seen.add(s)
      neighbors.push(nodeById.get(s))
    }
  }
  // Fallback to tags/backlinks if graphData hasn't synced yet
  if (neighbors.length === 0) {
    for (const tag of (activeNote.tags || []).slice(0, 4)) {
      neighbors.push({ id: `tag:${tag}`, type: 'tag', label: `#${tag}` })
    }
    for (const bk of (activeNote.backlinks || []).slice(0, 4)) {
      neighbors.push({ id: `note:${bk.id}`, entity_id: bk.id, type: 'note', label: bk.title })
    }
  }

  const shown = neighbors.slice(0, 7)
  const cx = 128
  const cy = 88
  const r = 56

  return (
    <div className="relative h-44 rounded-2xl border border-border/80 bg-background/80 overflow-hidden">
      <button
        type="button"
        onClick={onOpenFullGraph}
        title="Expand to full Knowledge Graph"
        aria-label="Expand to full Knowledge Graph"
        className="absolute top-2 right-2 z-10 p-1.5 rounded-lg bg-card/90 hover:bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors"
      >
        <Maximize2 className="w-3 h-3" />
      </button>

      <svg viewBox="0 0 256 176" className="w-full h-full select-none">
        {shown.map((nb, idx) => {
          const angle = (idx / Math.max(1, shown.length)) * Math.PI * 2 - Math.PI / 2
          const nx = cx + Math.cos(angle) * r
          const ny = cy + Math.sin(angle) * r
          const color =
            nb.type === 'note' ? '#6366f1'
            : nb.type === 'tag' ? '#a855f7'
            : nb.type === 'task' ? '#f59e0b'
            : '#10b981'
          const clickable = nb.type === 'note' && nb.entity_id
          return (
            <g
              key={nb.id}
              onClick={() => clickable && onOpenNote(nb.entity_id)}
              className={clickable ? 'cursor-pointer' : ''}
            >
              <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
              <circle cx={nx} cy={ny} r="6.5" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.5" />
              <text
                x={nx}
                y={ny + (ny >= cy ? 14 : -10)}
                textAnchor="middle"
                fontSize="8.5"
                fill="currentColor"
                fillOpacity="0.78"
                className="font-medium"
              >
                {(nb.label || '').slice(0, 18)}
              </text>
            </g>
          )
        })}

        <circle cx={cx} cy={cy} r="13" fill="#f97316" fillOpacity="0.18" />
        <circle cx={cx} cy={cy} r="7.5" fill="#f97316" />
        <text x={cx} y={cy + 20} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="currentColor">
          {(activeNote.title || 'Note').slice(0, 22)}
        </text>
      </svg>
    </div>
  )
}

const splitVaultPath = (rawPath) => {
  const clean = (rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '')
  const idx = clean.lastIndexOf('/')
  if (idx === -1) return { folder: 'General', fileName: clean }
  return { folder: clean.slice(0, idx) || 'General', fileName: clean.slice(idx + 1) }
}

const joinVaultPath = (folder, fileName) => {
  const f = (folder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const name = (fileName || '').replace(/\\/g, '/').replace(/^\/+/, '')
  return f ? `${f}/${name}` : name
}

const formatSourceHost = (url) => {
  if (!url || typeof url !== 'string') return null
  try {
    const parsed = new URL(url.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

export const VaultNoteWorkspace = ({
  search,
  onSearchChange,
  notes = [],
  graphData,
  groupedNotes,
  activeNote,
  editorView,
  onEditorViewChange,
  draftPath,
  onDraftPathChange,
  draftSourceUrl,
  onDraftSourceUrlChange,
  draftContent,
  onDraftContentChange,
  renderedMarkdown,
  markdownComponents,
  editorRef,
  imageUploadRef,
  busy,
  onOpenNote,
  onStartNewInFolder,
  onSaveNote,
  onCancelEdit,
  onDeleteNote,
  onImageUpload,
  onEditorPaste,
  onLinkRelated,
  onExtractTasks,
  onQuizNote,
  onOpenFullGraph,
}) => {
  const [explorerOpen, setExplorerOpen] = useState(true)
  const [contextOpen, setContextOpen] = useState(true)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [collapsedFolders, setCollapsedFolders] = useState({})
  const [showEmptyFolders, setShowEmptyFolders] = useState(false)
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [pinnedIds, setPinnedIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('levelup_pinned_notes') || '[]') } catch { return [] }
  })
  const [recentIds, setRecentIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('levelup_recent_notes') || '[]') } catch { return [] }
  })
  const actionsRef = useRef(null)
  const readerRef = useRef(null)

  const activeFolders = groupedNotes.filter((g) => g.items.length > 0)
  const emptyFolders = groupedNotes.filter((g) => g.items.length === 0)
  const folderOptions = Array.from(new Set(['Study', 'DSA', 'Systems', 'Notes', ...groupedNotes.map((g) => g.folder)]))
  const { folder: draftFolder, fileName: draftFileName } = splitVaultPath(draftPath)
  const outlineItems = extractMarkdownOutline(editorView === 'preview' ? (activeNote?.content || activeNote?.excerpt || '') : draftContent)

  useEffect(() => {
    if (!activeNote?.id) return
    setRecentIds((prev) => {
      const next = [activeNote.id, ...prev.filter((id) => id !== activeNote.id)].slice(0, 5)
      try { localStorage.setItem('levelup_recent_notes', JSON.stringify(next)) } catch {}
      return next
    })
  }, [activeNote?.id])

  const togglePinNote = (e, noteId) => {
    e.stopPropagation()
    setPinnedIds((prev) => {
      const next = prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [noteId, ...prev]
      try { localStorage.setItem('levelup_pinned_notes', JSON.stringify(next)) } catch {}
      return next
    })
  }

  const allNotesById = new Map(notes.map((n) => [n.id, n]))
  const quickNotes = Array.from(new Set([...pinnedIds, ...recentIds]))
    .map((id) => allNotesById.get(id))
    .filter(Boolean)
    .slice(0, 4)

  const scrollToHeading = (headingText) => {
    const container = readerRef.current
    if (!container) return
    const headings = container.querySelectorAll('h1, h2, h3')
    const target = Array.from(headings).find(
      (el) => el.textContent?.trim().toLowerCase() === headingText.trim().toLowerCase()
    )
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const toggleFolder = (folder) => {
    setCollapsedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }))
  }

  const handleCreateFolderSubmit = (e) => {
    e.preventDefault()
    const clean = newFolderName.trim().replace(/^\/+|\/+$/g, '')
    if (!clean) return
    setCreatingFolder(false)
    setNewFolderName('')
    onStartNewInFolder(clean, '')
  }

  useEffect(() => {
    if (editorView === 'split' && typeof window !== 'undefined' && window.innerWidth < 1280) {
      setExplorerOpen(false)
    }
  }, [editorView])

  useEffect(() => {
    if (!actionsOpen) return
    const onDown = (e) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target)) setActionsOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [actionsOpen])

  return (
    <div className="flex-1 min-h-0 flex relative overflow-hidden bg-background">
      {/* Left Pane: Collapsible Native Vault Explorer */}
      {explorerOpen && (
        <aside className="w-72 shrink-0 border-r border-border bg-card/50 flex flex-col min-h-0 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:bg-card max-md:shadow-xl">
          <div className="p-3 border-b border-border/70 shrink-0 space-y-2">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="vault-note-search"
                  name="vault-note-search"
                  aria-label="Filter vault notes"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search folders or files..."
                  className="w-full h-9 pl-8 pr-3 rounded-xl border border-border bg-secondary/40 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-orange-500/50 transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="h-9 px-2.5 rounded-xl border border-border bg-secondary/40 hover:bg-secondary text-foreground/80 hover:text-orange-600 transition-colors shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold"
                title="Create note in a new folder"
                aria-label="New folder"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            {creatingFolder && (
              <form onSubmit={handleCreateFolderSubmit} className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name (e.g. SystemDesign)"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-orange-500/40 bg-background text-xs text-foreground outline-none"
                />
                <button
                  type="submit"
                  className="h-8 px-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold shrink-0"
                >
                  Create
                </button>
              </form>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-3">
            {quickNotes.length > 0 && !search.trim() && (
              <div className="space-y-1 pb-2.5 border-b border-border/60">
                <div className="px-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <span>Recent &amp; Pinned</span>
                  <Pin className="w-3 h-3 opacity-70" />
                </div>
                <div className="space-y-0.5">
                  {quickNotes.map((n) => {
                    const isPinned = pinnedIds.includes(n.id)
                    const isActive = activeNote?.id === n.id
                    const fileName = (n.file_path || '').split('/').pop()
                    return (
                      <div
                        key={`quick-${n.id}`}
                        className={`group flex items-center gap-1 rounded-xl pr-1 transition-all ${
                          isActive
                            ? 'bg-orange-500/12 text-orange-600 dark:text-orange-400 border border-orange-500/20'
                            : 'hover:bg-secondary/80 text-foreground/90'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenNote(n.id)}
                          className="flex-1 min-w-0 text-left px-2.5 py-1.5 flex items-start gap-2"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-75" />
                          <div className="min-w-0 flex-1">
                            <div className={`text-xs truncate ${isActive ? 'font-bold' : 'font-medium'}`}>{n.title}</div>
                            {fileName && <div className="text-[10px] font-mono text-muted-foreground truncate">{fileName}</div>}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => togglePinNote(e, n.id)}
                          title={isPinned ? 'Unpin note' : 'Pin note'}
                          className={`p-1 rounded-md transition-opacity ${
                            isPinned ? 'text-orange-500 opacity-100' : 'text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground'
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="px-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Folders</span>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-orange-500"
                title="New folder"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {activeFolders.length === 0 && emptyFolders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center px-2">
                No notes yet. Click <strong>New Note</strong> or the folder icon above.
              </p>
            ) : (
              <>
                {activeFolders.map(({ folder, label, items }) => {
                  const isCollapsed = !!collapsedFolders[folder]
                  const displayName = label !== folder ? label : folder
                  return (
                    <div key={folder} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-1 px-1.5 py-1 rounded-lg hover:bg-secondary/50 group">
                        <button
                          type="button"
                          onClick={() => toggleFolder(folder)}
                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-xs font-semibold text-foreground/90"
                          title={folder}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          )}
                          {isCollapsed ? (
                            <Folder className="w-3.5 h-3.5 text-orange-500/80 shrink-0" />
                          ) : (
                            <FolderOpen className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                          )}
                          <span className="truncate">{displayName}</span>
                          <span className="text-[10px] font-medium text-muted-foreground shrink-0">({items.length})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartNewInFolder(folder, label !== folder ? label : '')}
                          className="p-1 rounded-md hover:bg-secondary text-orange-600 dark:text-orange-400 shrink-0"
                          title={`New note in ${folder}`}
                          aria-label={`Add note in ${folder}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {!isCollapsed && (
                        <div className="pl-3 space-y-0.5 border-l border-border/60 ml-3">
                          {items.map((n) => {
                            const fileName = (n.file_path || '').split('/').pop()
                            const isActive = activeNote?.id === n.id
                            return (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => {
                                  onOpenNote(n.id)
                                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setExplorerOpen(false)
                                  }
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-xl flex items-start gap-2 transition-all ${
                                  isActive
                                    ? 'bg-orange-500/12 text-orange-600 dark:text-orange-400 border border-orange-500/20'
                                    : 'hover:bg-secondary/80 text-foreground/90'
                                }`}
                              >
                                <FileText className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-75" />
                                <div className="min-w-0 flex-1">
                                  <div className={`text-xs truncate ${isActive ? 'font-bold' : 'font-medium'}`}>{n.title}</div>
                                  {fileName && (
                                    <div className="text-[10px] font-mono text-muted-foreground truncate">{fileName}</div>
                                  )}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}

                {emptyFolders.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-border/60">
                    <button
                      type="button"
                      onClick={() => setShowEmptyFolders((v) => !v)}
                      className="w-full flex items-center gap-1.5 px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showEmptyFolders ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      <span>Empty task folders ({emptyFolders.length})</span>
                    </button>
                    {showEmptyFolders && (
                      <div className="mt-1 space-y-1 pl-2">
                        {emptyFolders.map(({ folder, label }) => (
                          <div
                            key={folder}
                            className="flex items-center justify-between gap-1 px-2 py-1 rounded-lg hover:bg-secondary/50 text-xs text-muted-foreground"
                          >
                            <span className="truncate flex items-center gap-1.5" title={folder}>
                              <Folder className="w-3 h-3 shrink-0 opacity-60" />
                              <span className="truncate">{label}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onStartNewInFolder(folder, label !== folder ? label : '')}
                              className="p-0.5 rounded hover:bg-secondary text-orange-600 dark:text-orange-400 shrink-0"
                              title={`Add note in ${folder}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      )}

      {/* Right Pane: Full-Height Native Document Canvas */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-background">
        {activeNote ? (
          <>
            {/* Compact Sticky Note Sub-bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2.5 border-b border-border bg-card/30 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setExplorerOpen((v) => !v)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors shrink-0"
                  title={explorerOpen ? 'Hide notes sidebar' : 'Show notes sidebar'}
                  aria-label={explorerOpen ? 'Hide notes sidebar' : 'Show notes sidebar'}
                >
                  {explorerOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
                </button>
                <span className="text-xs font-semibold font-mono text-indigo-500 dark:text-indigo-400 truncate">
                  {activeNote.id ? activeNote.file_path : 'New Cloud Note'}
                </span>
                {!activeNote.id && (
                  <span className="px-2 py-0.5 rounded-full bg-orange-500/12 text-orange-600 dark:text-orange-400 text-[10px] font-bold shrink-0">
                    Unsaved
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {!activeNote.id && editorView === 'preview' && onCancelEdit && (
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    disabled={busy}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-secondary hover:bg-secondary/80 border border-border text-[11px] font-semibold text-foreground transition-colors"
                  >
                    <X className="w-3 h-3" /> Discard
                  </button>
                )}
                <div className="inline-flex p-0.5 rounded-xl bg-secondary border border-border">
                  {[
                    { id: 'preview', label: 'Read' },
                    { id: 'split', label: 'Split', icon: Columns2 },
                    { id: 'edit', label: 'Edit' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onEditorViewChange(mode.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        editorView === mode.id
                          ? 'bg-card text-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {mode.icon && <mode.icon className="w-3 h-3" />}
                      {mode.label}
                    </button>
                  ))}
                </div>

                {activeNote.id && (
                  <div className="relative" ref={actionsRef}>
                    <button
                      type="button"
                      onClick={() => setActionsOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-secondary/70 hover:bg-secondary border border-border text-xs font-semibold text-foreground transition-colors"
                      title="Note actions"
                      aria-label="Note actions"
                      aria-expanded={actionsOpen}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {actionsOpen && (
                      <div className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-card border border-border shadow-xl p-1.5 z-40 text-xs space-y-0.5">
                        <button
                          type="button"
                          onClick={() => { setActionsOpen(false); onQuizNote?.() }}
                          disabled={busy}
                          className="w-full flex items-start gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary text-left transition-colors disabled:opacity-50"
                        >
                          <Brain className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold text-foreground">Quiz Me on This Note</div>
                            <div className="text-[11px] text-muted-foreground">3 active-recall questions from note</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setActionsOpen(false); onLinkRelated() }}
                          disabled={busy}
                          className="w-full flex items-start gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary text-left transition-colors disabled:opacity-50"
                        >
                          <Sparkles className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold text-foreground">Auto-Link Related Notes</div>
                            <div className="text-[11px] text-muted-foreground">Insert [[WikiLinks]] across Vault</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setActionsOpen(false); onExtractTasks() }}
                          className="w-full flex items-start gap-2.5 px-3 py-2 rounded-xl hover:bg-secondary text-left transition-colors"
                        >
                          <ListTodo className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold text-foreground">Send Checklist to Tasks</div>
                            <div className="text-[11px] text-muted-foreground">Turn [ ] items into Kanban cards</div>
                          </div>
                        </button>
                        <div className="pt-1 mt-1 border-t border-border/80">
                          <button
                            type="button"
                            onClick={() => { setActionsOpen(false); onDeleteNote() }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-destructive/10 text-destructive font-semibold text-left transition-colors"
                          >
                            <Trash2 className="w-4 h-4 shrink-0" />
                            <span>Delete Note</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setContextOpen((v) => !v)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors shrink-0"
                  title={contextOpen ? 'Hide graph & outline panel' : 'Show graph & outline panel'}
                  aria-label={contextOpen ? 'Hide graph & outline panel' : 'Show graph & outline panel'}
                >
                  {contextOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {editorView !== 'preview' ? (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Metadata Bar */}
                <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-2.5 border-b border-border/70 bg-secondary/15 shrink-0">
                  <div className="flex items-center gap-1.5 flex-1 min-w-[260px]">
                    <div className="relative flex-1 min-w-[110px] max-w-[180px]">
                      <Folder className="w-3.5 h-3.5 text-orange-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <label htmlFor="vault-note-folder" className="sr-only">Folder</label>
                      <input
                        id="vault-note-folder"
                        list="vault-folder-options"
                        value={draftFolder}
                        onChange={(e) => onDraftPathChange(joinVaultPath(e.target.value, draftFileName))}
                        placeholder="Folder"
                        title="Folder name"
                        className="w-full h-9 pl-8 pr-2.5 rounded-xl border border-border bg-background text-xs font-medium text-foreground outline-none focus:border-orange-500/50 transition-colors"
                      />
                      <datalist id="vault-folder-options">
                        {folderOptions.map((f) => <option key={f} value={f} />)}
                      </datalist>
                    </div>
                    <span className="text-muted-foreground font-mono text-xs select-none">/</span>
                    <div className="relative flex-[1.5] min-w-[140px]">
                      <FileText className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <label htmlFor="vault-note-path" className="sr-only">File name</label>
                      <input
                        id="vault-note-path"
                        name="vault-note-path"
                        value={draftFileName}
                        onChange={(e) => onDraftPathChange(joinVaultPath(draftFolder, e.target.value))}
                        onBlur={() => {
                          if (draftFileName.trim() && !draftFileName.trim().endsWith('.md')) {
                            onDraftPathChange(joinVaultPath(draftFolder, `${draftFileName.trim()}.md`))
                          }
                        }}
                        placeholder="my-note.md"
                        title="Markdown file name"
                        className="w-full h-9 pl-8 pr-3 rounded-xl border border-border bg-background text-xs font-mono text-foreground outline-none focus:border-orange-500/50 transition-colors"
                      />
                    </div>
                  </div>
                  <label htmlFor="vault-note-source-url" className="sr-only">Source URL</label>
                  <input
                    id="vault-note-source-url"
                    name="vault-note-source-url"
                    type="url"
                    value={draftSourceUrl || ''}
                    onChange={(e) => onDraftSourceUrlChange?.(e.target.value)}
                    placeholder="Source URL (https://... optional)"
                    className="flex-1 min-w-[180px] h-9 px-3 rounded-xl border border-border bg-background text-xs text-foreground outline-none focus:border-orange-500/50 transition-colors"
                  />
                  <input
                    ref={imageUploadRef}
                    id="vault-image-upload"
                    name="vault-image-upload"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) onImageUpload(e.target.files[0])
                      e.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => imageUploadRef.current?.click()}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-background hover:bg-secondary border border-border text-xs font-semibold transition-colors"
                    title="Upload or paste diagram (Ctrl+V in editor)"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-orange-500" /> Image
                  </button>
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-background hover:bg-secondary border border-border text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                    title={activeNote.id ? 'Discard unsaved edits' : 'Cancel new note'}
                  >
                    <X className="w-3.5 h-3.5" /> Cancel
                  </button>
                  <button
                    type="button"
                    onClick={onSaveNote}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-all shadow-xs"
                  >
                    <Save className="w-3.5 h-3.5" /> Save
                  </button>
                </div>

                {/* Full-Height Editor / Split Canvas */}
                <div className={`flex-1 min-h-0 grid ${editorView === 'split' ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border' : 'grid-cols-1'}`}>
                  <div className="min-h-0 flex flex-col">
                    <label htmlFor="vault-note-editor" className="sr-only">Markdown note content</label>
                    <textarea
                      ref={editorRef}
                      id="vault-note-editor"
                      name="vault-note-editor"
                      value={draftContent}
                      onChange={(e) => onDraftContentChange(e.target.value)}
                      onPaste={onEditorPaste}
                      placeholder="Write study notes, code snippets, [[WikiLinks]], or paste screenshots (Ctrl+V)..."
                      className="flex-1 w-full px-6 sm:px-8 py-6 bg-background text-sm font-mono leading-[1.7] text-foreground resize-none outline-none border-0"
                    />
                  </div>
                  {editorView === 'split' && (
                    <div className="min-h-0 overflow-y-auto px-6 sm:px-8 py-6 bg-card/20">
                      <div className="vault-markdown max-w-[70ch] mx-auto w-full">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                          {renderedMarkdown || '*Live preview appears here...*'}
                        </ReactMarkdown>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-4 sm:px-6 py-1.5 border-t border-border/70 bg-card/30 text-[11px] text-muted-foreground flex items-center justify-between shrink-0">
                  <span>Ctrl+S saves • Ctrl+V pastes images</span>
                  <span>Markdown + GFM + [[WikiLinks]]</span>
                </div>
              </div>
            ) : (
              /* Full-Height Native Document Reader */
              <div ref={readerRef} className="flex-1 min-h-0 overflow-y-auto">
                <article className="max-w-[74ch] mx-auto w-full px-6 sm:px-10 lg:px-14 py-7 sm:py-10 space-y-6">
                  {(formatSourceHost(activeNote.source_url) || activeNote.tags?.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2 pb-2">
                      {formatSourceHost(activeNote.source_url) && (
                        <a
                          href={activeNote.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={activeNote.source_url}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 text-xs font-semibold text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 hover:bg-indigo-500/20 transition-colors"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span>Source: {formatSourceHost(activeNote.source_url)}</span>
                        </a>
                      )}
                      {activeNote.tags?.map((tag) => (
                        <span key={tag} className="px-2.5 py-0.5 rounded-full bg-secondary text-xs font-medium text-muted-foreground border border-border">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="vault-markdown">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                      {renderedMarkdown}
                    </ReactMarkdown>
                  </div>

                  {activeNote.backlinks?.length > 0 && (
                    <div className="pt-6 border-t border-border space-y-2">
                      <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5" /> Linked References
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {activeNote.backlinks.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => onOpenNote(b.id)}
                            className="px-3 py-1 rounded-xl bg-secondary text-xs font-medium text-foreground hover:text-orange-500 transition-colors"
                          >
                            [[{b.title}]]
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-muted-foreground space-y-2.5 p-6">
            <FileText className="w-9 h-9 text-orange-500/70" />
            <p className="text-sm font-semibold text-foreground">Select or Create a Note</p>
            <p className="max-w-sm leading-relaxed">
              Pick any study folder on the left or click <strong>New Note</strong> to start writing native Markdown notes with [[wikilinks]].
            </p>
          </div>
        )}
      </div>

      {/* Right Pane: Local Graph & Outline Sidebar */}
      {contextOpen && (
        <aside className="hidden lg:flex w-72 shrink-0 border-l border-border bg-card/40 flex-col min-h-0">
          <div className="px-4 py-3 border-b border-border/70 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-orange-500" /> Graph &amp; Context
            </span>
            <div className="flex items-center gap-1">
              {onOpenFullGraph && (
                <button
                  type="button"
                  onClick={onOpenFullGraph}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                  title="Open full Knowledge Graph"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setContextOpen(false)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                title="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-5">
            <MiniLocalGraph
              activeNote={activeNote}
              graphData={graphData}
              onOpenNote={onOpenNote}
              onOpenFullGraph={onOpenFullGraph}
            />

            <div className="space-y-2 pt-2 border-t border-border/60">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <List className="w-3.5 h-3.5 text-muted-foreground" /> Outline
              </div>
              {outlineItems.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Add <code className="font-mono"># Headings</code> to see a quick outline here.
                </p>
              ) : (
                <div className="space-y-1 border-l border-border/70 ml-1.5 pl-2.5">
                  {outlineItems.map((item, idx) => (
                    <button
                      key={`${idx}-${item.text}`}
                      type="button"
                      onClick={() => scrollToHeading(item.text)}
                      style={{ paddingLeft: `${(item.level - 1) * 10}px` }}
                      className="w-full text-left py-1 text-xs text-muted-foreground hover:text-orange-600 dark:hover:text-orange-400 truncate transition-colors block"
                      title={item.text}
                    >
                      {item.text}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  )
}

export default VaultNoteWorkspace
