import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Brain, CheckCircle2, FileText, Loader2, MoreVertical, Network, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Plus, X } from 'lucide-react'
import { v1Api } from '../../services/v1Api'
import { resolveAssetUrl } from '../../services/httpClient'
import { useToast } from '../../contexts/ToastContext'
import { useTasks } from '../../contexts/TaskContext'
import { useTheme } from '../../contexts/ThemeContext'
import VaultGraphCanvas from './VaultGraphCanvas'
import VaultNoteWorkspace from './VaultNoteWorkspace'

const NOTE_TEMPLATES = [
  {
    id: 'dsa',
    label: 'DSA Problem',
    defaultPath: (ts) => `DSA/Problem_${ts}.md`,
    content: `---\ntags: [dsa, leetcode]\n---\n# Problem Title\n\n- **Pattern:** \n- **Time / Space:** \`O(n)\` / \`O(1)\`\n\n## Intuition\n\n- [ ] Re-solve without hints in 3 days\n`,
  },
  {
    id: 'system',
    label: 'System Design',
    defaultPath: (ts) => `Systems/Design_${ts}.md`,
    content: `---\ntags: [system-design]\n---\n# System Name\n\n## Requirements & Architecture\n\n- [ ] Sketch architecture diagram & paste here\n`,
  },
  {
    id: 'study',
    label: 'Study Log',
    defaultPath: () => `Study/Log_${new Date().toISOString().slice(0, 10)}.md`,
    content: `---\ntags: [study-log]\n---\n# Study Session — ${new Date().toISOString().slice(0, 10)}\n\n## Key Takeaways\n- \n`,
  },
]

const stripFrontmatter = (raw = '') =>
  String(raw).replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '')

const linkifyWikiLinks = (raw = '') =>
  stripFrontmatter(raw).replace(/\[\[([^\]]+)\]\]/g, (_m, target) => {
    const clean = target.trim()
    return `[ [[${clean}]] ](#vault-wiki:${encodeURIComponent(clean)})`
  })

export const KnowledgeGraphPanel = ({ onOpenSkill }) => {
  const toast = useToast()
  const { tasks = [], refreshTasks } = useTasks()
  const [searchParams, setSearchParams] = useSearchParams()
  const { theme } = useTheme()
  const containerRef = useRef(null)
  const fgRef = useRef(null)
  const imageUploadRef = useRef(null)
  const editorRef = useRef(null)
  const moreRef = useRef(null)
  const lastNoteIdRef = useRef(null)

  const [workspaceTab, setWorkspaceTab] = useState('graph')
  const [graphData, setGraphData] = useState({ nodes: [], links: [] })
  const [notes, setNotes] = useState([])
  const [search, setSearch] = useState('')
  const [selectedNode, setSelectedNode] = useState(null)
  const [hoveredNodeId, setHoveredNodeId] = useState(null)
  const [activeNote, setActiveNote] = useState(null)
  const [editorView, setEditorView] = useState('preview')
  const [draftPath, setDraftPath] = useState('')
  const [draftContent, setDraftContent] = useState('')
  const [draftSourceUrl, setDraftSourceUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [explorerOpen, setExplorerOpen] = useState(true)
  const [contextOpen, setContextOpen] = useState(true)
  const [dims, setDims] = useState({ width: 900, height: 540 })
  const [graphSearch, setGraphSearch] = useState('')
  const [visibleTypes, setVisibleTypes] = useState({
    note: true,
    tag: true,
    task: true,
    skill: true,
    roadmap: true,
  })
  const [showOrphans, setShowOrphans] = useState(true)
  const [localFocusId, setLocalFocusId] = useState(null)
  const [quizOpen, setQuizOpen] = useState(false)
  const [quizBusy, setQuizBusy] = useState(false)
  const [quizData, setQuizData] = useState(null)
  const [quizAnswers, setQuizAnswers] = useState({})

  const loadData = async () => {
    try {
      const [g, n] = await Promise.all([v1Api.getGraph('all'), v1Api.listVaultNotes()])
      setGraphData({
        nodes: (g.nodes || []).map((node) => ({ ...node })),
        links: (g.links || []).map((link) => ({ ...link })),
      })
      setNotes(n || [])
    } catch {
      toast?.error?.('Could not load knowledge graph')
    }
  }

  useEffect(() => {
    loadData()
    const onVaultUpdated = () => { loadData() }
    window.addEventListener('levelup:vault-updated', onVaultUpdated)
    return () => window.removeEventListener('levelup:vault-updated', onVaultUpdated)
  }, [])

  useEffect(() => {
    if (!moreOpen) return
    const onDown = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [moreOpen])

  const openNoteById = async (noteId, switchToNotes = false) => {
    try {
      const detail = await v1Api.getVaultNote(noteId)
      lastNoteIdRef.current = detail.id
      setActiveNote(detail)
      setDraftPath(detail.file_path)
      setDraftContent(detail.content || '')
      setDraftSourceUrl(detail.source_url || '')
      setEditorView('preview')
      if (switchToNotes) setWorkspaceTab('notes')
    } catch {
      toast?.error?.('Failed to load note')
    }
  }

  const startNewNoteInFolder = (folderPath, topicTitle = '') => {
    if (activeNote?.id) lastNoteIdRef.current = activeNote.id
    const cleanFolder = (folderPath || 'Study').replace(/^\/+|\/+$/g, '')
    const count = notes.filter((n) => (n.file_path || '').startsWith(`${cleanFolder}/`)).length + 1
    const baseTitle = topicTitle ? `${topicTitle} — Note ${count}` : `Note ${count}`
    setWorkspaceTab('notes')
    setActiveNote({ id: null, title: baseTitle, backlinks: [], tags: [] })
    setDraftPath(`${cleanFolder}/note-${count}.md`)
    setDraftContent(`# ${baseTitle}\n\nPaste study notes, code snippets, or screenshots here...\n`)
    setDraftSourceUrl('')
    setEditorView('split')
  }

  useEffect(() => {
    const noteParam = searchParams.get('note')
    if (noteParam) {
      openNoteById(noteParam, true)
      setSearchParams({}, { replace: true })
      return
    }
    const folderParam = searchParams.get('folder')
    const taskIdParam = searchParams.get('taskId')
    if (!folderParam) return
    setWorkspaceTab('notes')
    const cleanFolder = folderParam.replace(/^\/+|\/+$/g, '')
    const match = notes.find((n) => (n.file_path || '').startsWith(`${cleanFolder}/`))
    if (match) {
      openNoteById(match.id, true)
    } else {
      const taskObj = tasks.find((t) => t.id === taskIdParam || t.vault_folder === cleanFolder)
      startNewNoteInFolder(cleanFolder, taskObj?.title)
    }
    setSearchParams({}, { replace: true })
  }, [searchParams, notes.length])

  const fitGraph = () => {
    const fg = fgRef.current
    if (!fg) return
    fg.zoomToFit?.(250, 96)
    setTimeout(() => {
      const currentZoom = fg.zoom?.()
      if (typeof currentZoom === 'number' && currentZoom > 2.0) fg.zoom(2.0, 200)
    }, 280)
  }

  useEffect(() => {
    if (workspaceTab !== 'graph') return
    const el = containerRef.current
    if (!el) return
    const syncSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setDims({ width: Math.floor(rect.width), height: Math.floor(rect.height) })
        setTimeout(fitGraph, 60)
      }
    }
    syncSize()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncSize)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', syncSize)
    return () => window.removeEventListener('resize', syncSize)
  }, [workspaceTab])

  const handleSaveNote = async () => {
    if (!draftPath.trim()) return
    const cleanSource = draftSourceUrl.trim()
    if (cleanSource && !/^https?:\/\//i.test(cleanSource)) {
      toast?.error?.('Source URL must start with http:// or https://')
      return
    }
    setBusy(true)
    try {
      const saved = await v1Api.saveVaultNote(draftPath.trim(), draftContent, cleanSource)
      toast?.success?.('Note saved to cloud vault')
      await loadData()
      if (saved?.id) await openNoteById(saved.id, true)
      if (editorView === 'edit') setEditorView('preview')
    } catch (err) {
      toast?.error?.(err?.response?.data?.detail || 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (workspaceTab !== 'notes' || editorView === 'preview') return
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        handleSaveNote()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [workspaceTab, editorView, draftPath, draftContent, draftSourceUrl])

  const insertAtCursor = (snippet) => {
    const el = editorRef.current
    if (!el) {
      setDraftContent((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${snippet}\n`)
      return
    }
    const start = el.selectionStart ?? draftContent.length
    const end = el.selectionEnd ?? draftContent.length
    const next = draftContent.slice(0, start) + snippet + draftContent.slice(end)
    setDraftContent(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + snippet.length, start + snippet.length)
    })
  }

  const handleImageUpload = async (file) => {
    if (!file || !file.type?.startsWith('image/')) return
    setBusy(true)
    try {
      const res = await v1Api.uploadVaultAsset(file)
      insertAtCursor(`![${file.name?.replace(/\.[^.]+$/, '') || 'diagram'}](${res.url})`)
      toast?.success?.('Image uploaded to Cloud Vault')
    } catch (err) {
      toast?.error?.(err?.response?.data?.detail || 'Image upload failed')
    } finally {
      setBusy(false)
    }
  }

  const handleEditorPaste = (e) => {
    const imgItem = Array.from(e.clipboardData?.items || []).find((it) => it.type?.startsWith('image/'))
    if (imgItem) {
      const file = imgItem.getAsFile()
      if (file) {
        e.preventDefault()
        handleImageUpload(file)
      }
    }
  }

  const handleWikiClick = (targetName) => {
    const needle = targetName.trim().toLowerCase()
    const match = notes.find((n) =>
      n.title?.toLowerCase() === needle ||
      n.file_path?.toLowerCase() === needle ||
      n.file_path?.toLowerCase().endsWith(`/${needle}.md`) ||
      n.file_path?.toLowerCase() === `${needle}.md`
    )
    if (match) {
      openNoteById(match.id, true)
      return
    }
    if (activeNote?.id) lastNoteIdRef.current = activeNote.id
    setWorkspaceTab('notes')
    setActiveNote({ id: null, title: targetName, backlinks: [], tags: [] })
    setDraftPath(`Notes/${targetName.replace(/[^a-zA-Z0-9/_-]+/g, '_')}.md`)
    setDraftContent(`# ${targetName}\n\nCreated from wikilink.\n\n- [ ] Write key notes\n`)
    setDraftSourceUrl('')
    setEditorView('split')
  }

  const handleExtractTasks = async () => {
    if (!activeNote?.id) return
    try {
      const res = await v1Api.extractNoteTasks(activeNote.id)
      toast?.success?.(`Added ${res.created_count} task(s) to Kanban`)
      if (refreshTasks) await refreshTasks()
    } catch {
      toast?.error?.('Failed to extract tasks')
    }
  }

  const handleLinkRelated = async () => {
    if (!activeNote?.id) return
    setBusy(true)
    try {
      const res = await v1Api.linkRelatedNotes(activeNote.id)
      const count = res?.added_links?.length || 0
      if (count > 0) {
        toast?.success?.(`Linked ${count} related note${count > 1 ? 's' : ''}: ${res.added_links.join(', ')}`)
        await Promise.all([loadData(), openNoteById(activeNote.id, true)])
      } else {
        toast?.info?.('No additional related notes found yet')
      }
    } catch {
      toast?.error?.('Could not link related notes')
    } finally {
      setBusy(false)
    }
  }

  const handleQuizActiveNote = async () => {
    if (!activeNote?.id) return
    setQuizOpen(true)
    setQuizBusy(true)
    setQuizData(null)
    setQuizAnswers({})
    try {
      const res = await v1Api.generateVaultQuiz(activeNote.id)
      setQuizData(res)
    } catch (err) {
      toast?.error?.(err?.response?.data?.detail || 'Could not generate quiz')
      setQuizOpen(false)
    } finally {
      setQuizBusy(false)
    }
  }

  const handleDeleteNote = async () => {
    if (!activeNote?.id) return
    await v1Api.deleteVaultNote(activeNote.id)
    if (lastNoteIdRef.current === activeNote.id) lastNoteIdRef.current = null
    setActiveNote(null)
    setSelectedNode(null)
    toast?.success?.('Note deleted')
    await loadData()
  }

  const handleCancelEdit = () => {
    if (activeNote?.id) {
      setDraftPath(activeNote.file_path || '')
      setDraftContent(activeNote.content || '')
      setDraftSourceUrl(activeNote.source_url || '')
      setEditorView('preview')
      return
    }
    const prevId = lastNoteIdRef.current
    const prevNote = prevId ? notes.find((n) => n.id === prevId) : null
    if (prevNote) {
      openNoteById(prevNote.id, true)
    } else if (notes.length > 0) {
      openNoteById(notes[0].id, true)
    } else {
      setActiveNote(null)
      setDraftPath('')
      setDraftContent('')
      setDraftSourceUrl('')
      setEditorView('preview')
    }
  }

  const startNewNote = (template = null) => {
    if (activeNote?.id) lastNoteIdRef.current = activeNote.id
    const ts = new Date().toISOString().slice(0, 10)
    setWorkspaceTab('notes')
    if (template) {
      setActiveNote({ id: null, title: template.label, backlinks: [], tags: [] })
      setDraftPath(template.defaultPath(ts))
      setDraftContent(template.content)
      setDraftSourceUrl('')
    } else {
      setActiveNote({ id: null, title: 'New Note', backlinks: [], tags: [] })
      setDraftPath('Study/New_Note.md')
      setDraftContent('# New Study Note\n\nLink concepts with [[SQLAlchemy]] #backend\n- [ ] Practice exercises\n')
      setDraftSourceUrl('')
    }
    setEditorView('split')
  }

  const handleZoomBy = (factor) => {
    const fg = fgRef.current
    if (!fg) return
    fg.zoom(Math.max(0.4, Math.min(2.5, (fg.zoom?.() || 1) * factor)), 200)
  }

  const groupedNotes = useMemo(() => {
    const groups = {}
    const labelMap = {}
    for (const t of tasks) {
      if (!t.vault_folder) continue
      const folder = t.vault_folder.replace(/^\/+|\/+$/g, '')
      if (!groups[folder]) groups[folder] = []
      labelMap[folder] = t.estimated_minutes ? `${t.title} (${t.estimated_minutes}m)` : t.title
    }
    for (const n of notes) {
      const hay = `${n.title} ${n.file_path} ${(n.tags || []).join(' ')} ${n.excerpt || ''}`.toLowerCase()
      if (!hay.includes(search.toLowerCase())) continue
      const norm = (n.file_path || '').replace(/^\/+/, '')
      const idx = norm.lastIndexOf('/')
      const folder = idx > 0 ? norm.slice(0, idx) : 'General'
      if (!groups[folder]) groups[folder] = []
      groups[folder].push(n)
    }
    return Object.entries(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([folder, items]) => ({ folder, label: labelMap[folder] || folder, items }))
  }, [notes, search, tasks])

  const renderedMarkdown = useMemo(() => {
    const source = editorView === 'preview' ? (activeNote?.content || activeNote?.excerpt || '') : draftContent
    return linkifyWikiLinks(source)
  }, [activeNote, editorView, draftContent])

  const obsidianGraph = useMemo(() => {
    const rawNodes = (graphData.nodes || []).map((n) => ({ ...n }))
    const rawLinks = (graphData.links || []).map((l) => ({
      ...l,
      source: typeof l.source === 'object' ? l.source?.id : l.source,
      target: typeof l.target === 'object' ? l.target?.id : l.target,
    }))

    // Synthesize Obsidian-style #tag hub nodes connecting notes sharing tags
    const tagHubs = new Map()
    if (visibleTypes.tag) {
      for (const n of rawNodes) {
        if (n.type !== 'note' || !Array.isArray(n.tags)) continue
        for (const rawTag of n.tags) {
          const clean = String(rawTag || '').trim().replace(/^#/, '')
          if (!clean) continue
          const tagId = `tag:${clean.toLowerCase()}`
          if (!tagHubs.has(tagId)) {
            tagHubs.set(tagId, {
              id: tagId,
              entity_id: clean,
              type: 'tag',
              label: `#${clean}`,
              color: '#a855f7',
              val: 4,
              noteIds: [],
            })
          }
          tagHubs.get(tagId).noteIds.push(n.id)
          rawLinks.push({ source: n.id, target: tagId, kind: 'has_tag' })
        }
      }
      for (const hub of tagHubs.values()) {
        hub.val = 4 + Math.min(hub.noteIds.length, 6)
        rawNodes.push(hub)
      }
    }

    const isTypeVisible = (type) => {
      if (type === 'phase') return visibleTypes.roadmap
      return visibleTypes[type] ?? true
    }

    const typeFilteredNodes = rawNodes.filter((n) => isTypeVisible(n.type))
    const visibleIds = new Set(typeFilteredNodes.map((n) => n.id))
    let activeLinks = rawLinks.filter((l) => visibleIds.has(l.source) && visibleIds.has(l.target))

    // Optional Obsidian 1-hop Local Graph isolation
    let scopedNodes = typeFilteredNodes
    if (localFocusId && visibleIds.has(localFocusId)) {
      const localIds = new Set([localFocusId])
      for (const l of activeLinks) {
        if (l.source === localFocusId) localIds.add(l.target)
        if (l.target === localFocusId) localIds.add(l.source)
      }
      scopedNodes = typeFilteredNodes.filter((n) => localIds.has(n.id))
      activeLinks = activeLinks.filter((l) => localIds.has(l.source) && localIds.has(l.target))
    }

    const degreeMap = new Map()
    const neighborMap = new Map()
    for (const l of activeLinks) {
      degreeMap.set(l.source, (degreeMap.get(l.source) || 0) + 1)
      degreeMap.set(l.target, (degreeMap.get(l.target) || 0) + 1)
      if (!neighborMap.has(l.source)) neighborMap.set(l.source, new Set())
      if (!neighborMap.has(l.target)) neighborMap.set(l.target, new Set())
      neighborMap.get(l.source).add(l.target)
      neighborMap.get(l.target).add(l.source)
    }

    let orphanCount = 0
    for (const n of scopedNodes) {
      const deg = degreeMap.get(n.id) || 0
      if (deg === 0) orphanCount += 1
      n.val = Math.max(4, (n.val || 5) + Math.min(deg * 0.8, 6))
    }

    const finalNodes = showOrphans
      ? scopedNodes
      : scopedNodes.filter((n) => (degreeMap.get(n.id) || 0) > 0)
    const finalIds = new Set(finalNodes.map((n) => n.id))
    const finalLinks = activeLinks.filter((l) => finalIds.has(l.source) && finalIds.has(l.target))

    const needle = graphSearch.trim().toLowerCase()
    const matchingIds = new Set()
    if (needle) {
      for (const n of finalNodes) {
        const hay = `${n.label || ''} ${n.file_path || ''} ${(n.tags || []).join(' ')}`.toLowerCase()
        if (hay.includes(needle)) matchingIds.add(n.id)
      }
    }

    return {
      nodes: finalNodes,
      links: finalLinks,
      neighborMap,
      matchingIds,
      stats: { nodes: finalNodes.length, links: finalLinks.length, orphans: orphanCount },
    }
  }, [graphData, visibleTypes, showOrphans, localFocusId, graphSearch])

  useEffect(() => {
    if (workspaceTab !== 'graph') return
    const fg = fgRef.current
    if (!fg) return
    try {
      fg.d3Force?.('charge')?.strength(-165)
      fg.d3Force?.('link')?.distance(78)
      fg.d3ReheatSimulation?.()
    } catch {}
  }, [workspaceTab, obsidianGraph.nodes.length])

  const markdownComponents = useMemo(() => ({
    a: ({ href = '', children, ...props }) => {
      if (href.startsWith('#vault-wiki:')) {
        const target = decodeURIComponent(href.slice('#vault-wiki:'.length))
        return (
          <button
            type="button"
            onClick={() => handleWikiClick(target)}
            className="text-orange-600 dark:text-orange-400 font-semibold underline decoration-dashed underline-offset-2 hover:text-orange-500 cursor-pointer"
          >
            {children}
          </button>
        )
      }
      return <a href={href} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>
    },
    img: ({ src = '', alt = '', ...props }) => (
      <img src={resolveAssetUrl(src)} alt={alt} className="max-w-full rounded-xl border border-border my-2 shadow-2xs" {...props} />
    ),
  }), [notes])

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full">
      <div className="relative z-30 shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 border-b border-border bg-card/60 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {workspaceTab === 'notes' && (
            <button
              type="button"
              onClick={() => setExplorerOpen((v) => !v)}
              className="p-1.5 rounded-xl bg-secondary/70 hover:bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors"
              title={explorerOpen ? 'Hide folders sidebar' : 'Show folders sidebar'}
              aria-label={explorerOpen ? 'Hide folders sidebar' : 'Show folders sidebar'}
            >
              {explorerOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>
          )}
          <h1 className="hidden lg:block text-sm font-bold tracking-tight text-foreground pr-2 border-r border-border">
            Knowledge <span className="layrs-editorial text-orange-600 dark:text-orange-400">Graph</span> &amp; Vault
          </h1>
          <div className="inline-flex p-1 rounded-2xl bg-secondary/90 border border-border gap-1">
            <button
              type="button"
              onClick={() => setWorkspaceTab('graph')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                workspaceTab === 'graph' ? 'bg-card text-foreground shadow-xs border border-border/60' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Network className="w-3.5 h-3.5 text-orange-500" /> Graph
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('notes')
                if (!activeNote && notes.length > 0) openNoteById(notes[0].id, false)
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                workspaceTab === 'notes' ? 'bg-card text-foreground shadow-xs border border-border/60' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-indigo-500" /> Notes ({notes.length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => startNewNote()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white transition-all shadow-xs active:scale-[0.98]"
          >
            <Plus className="w-3.5 h-3.5" /> New Note
          </button>

          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="p-2 rounded-xl bg-secondary/70 hover:bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors"
              title="Quick templates"
              aria-label="Quick templates"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {moreOpen && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-card border border-border shadow-xl p-1.5 z-50 space-y-0.5 text-xs">
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Quick Templates
                </div>
                {NOTE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => { setMoreOpen(false); startNewNote(tpl) }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-secondary font-medium text-foreground transition-colors"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {workspaceTab === 'notes' && (
            <button
              type="button"
              onClick={() => setContextOpen((v) => !v)}
              className="hidden lg:inline-flex p-2 rounded-xl bg-secondary/70 hover:bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors"
              title={contextOpen ? 'Hide graph & outline panel' : 'Show graph & outline panel'}
              aria-label={contextOpen ? 'Hide graph & outline panel' : 'Show graph & outline panel'}
            >
              {contextOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {workspaceTab === 'graph' ? (
        <VaultGraphCanvas
          containerRef={containerRef}
          fgRef={fgRef}
          dims={dims}
          graphData={obsidianGraph}
          isDark={theme === 'dark'}
          selectedNode={selectedNode}
          hoveredNodeId={hoveredNodeId}
          activeNote={activeNote}
          notes={notes}
          renderedMarkdown={renderedMarkdown}
          markdownComponents={markdownComponents}
          graphSearch={graphSearch}
          onGraphSearchChange={setGraphSearch}
          visibleTypes={visibleTypes}
          onToggleType={(typeKey) => setVisibleTypes((prev) => ({ ...prev, [typeKey]: !prev[typeKey] }))}
          showOrphans={showOrphans}
          onToggleOrphans={() => setShowOrphans((v) => !v)}
          localFocusId={localFocusId}
          onToggleLocalFocus={(nodeId) => setLocalFocusId((prev) => (prev === nodeId ? null : nodeId))}
          onNodeClick={async (node) => {
            setSelectedNode(node)
            if (node.type === 'note' && node.entity_id) await openNoteById(node.entity_id, false)
            else setActiveNote(null)
          }}
          onNodeHover={(node) => setHoveredNodeId(node?.id || null)}
          onCloseSelected={() => { setSelectedNode(null); setActiveNote(null) }}
          onZoomBy={handleZoomBy}
          onFitGraph={fitGraph}
          onOpenNoteEditor={() => setWorkspaceTab('notes')}
          onOpenNoteById={(id) => openNoteById(id, true)}
          onOpenBacklink={(id) => openNoteById(id, true)}
          onOpenSkill={onOpenSkill}
          onOpenTaskFolder={(node) => {
            const clean = node.vault_folder.replace(/^\/+|\/+$/g, '')
            const match = notes.find((n) => (n.file_path || '').startsWith(`${clean}/`))
            if (match) openNoteById(match.id, true)
            else startNewNoteInFolder(clean, node.label)
          }}
        />
      ) : (
        <VaultNoteWorkspace
          search={search}
          onSearchChange={setSearch}
          notes={notes}
          graphData={obsidianGraph}
          groupedNotes={groupedNotes}
          activeNote={activeNote}
          editorView={editorView}
          onEditorViewChange={setEditorView}
          draftPath={draftPath}
          onDraftPathChange={setDraftPath}
          draftSourceUrl={draftSourceUrl}
          onDraftSourceUrlChange={setDraftSourceUrl}
          draftContent={draftContent}
          onDraftContentChange={setDraftContent}
          renderedMarkdown={renderedMarkdown}
          markdownComponents={markdownComponents}
          editorRef={editorRef}
          imageUploadRef={imageUploadRef}
          busy={busy}
          onOpenNote={(id) => openNoteById(id, false)}
          onStartNewInFolder={startNewNoteInFolder}
          onSaveNote={handleSaveNote}
          onCancelEdit={handleCancelEdit}
          onDeleteNote={handleDeleteNote}
          onImageUpload={handleImageUpload}
          onEditorPaste={handleEditorPaste}
          onLinkRelated={handleLinkRelated}
          onExtractTasks={handleExtractTasks}
          onQuizNote={handleQuizActiveNote}
          onOpenFullGraph={() => setWorkspaceTab('graph')}
          explorerOpen={explorerOpen}
          onExplorerOpenChange={setExplorerOpen}
          contextOpen={contextOpen}
          onContextOpenChange={setContextOpen}
        />
      )}

      {quizOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-card border border-border shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <Brain className="w-5 h-5 text-emerald-500" />
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Active Recall Quiz {quizData?.topic ? `— ${quizData.topic}` : ''}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">Generated strictly from your note</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuizOpen(false)}
                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground"
                aria-label="Close quiz"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {quizBusy ? (
              <div className="py-10 flex flex-col items-center gap-3 text-xs text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                <span>Generating questions from your note...</span>
              </div>
            ) : (quizData?.questions || []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No quiz questions available for this note.</p>
            ) : (
              <div className="space-y-4">
                {quizData.questions.map((item, qIdx) => {
                  const chosen = quizAnswers[qIdx]
                  const answered = chosen !== undefined
                  return (
                    <div key={qIdx} className="p-4 rounded-2xl bg-secondary/30 border border-border space-y-2.5">
                      <p className="text-xs sm:text-sm font-semibold text-foreground">
                        {qIdx + 1}. {item.q}
                      </p>
                      <div className="space-y-1.5">
                        {(item.options || []).map((opt, optIdx) => {
                          const isCorrect = optIdx === item.answer_index
                          const isPicked = chosen === optIdx
                          let cls = 'bg-card border-border text-foreground hover:bg-secondary'
                          if (answered) {
                            if (isCorrect) cls = 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-semibold'
                            else if (isPicked) cls = 'bg-destructive/15 border-destructive/50 text-destructive'
                            else cls = 'bg-card/50 border-border text-muted-foreground opacity-70'
                          }
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              disabled={answered}
                              onClick={() => setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                              className={`w-full text-left px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 transition-colors ${cls}`}
                            >
                              <span>{opt}</span>
                              {answered && isCorrect && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default KnowledgeGraphPanel
