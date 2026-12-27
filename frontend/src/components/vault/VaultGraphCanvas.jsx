import React, { useState } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowRight, BookOpen, Eye, FileText, Focus, Hash, Link2, Maximize2, Search, X, ZoomIn, ZoomOut,
} from 'lucide-react'

const stripFrontmatter = (raw = '') =>
  String(raw).replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '')

const FILTER_GROUPS = [
  { key: 'note', label: 'Notes', color: 'bg-indigo-500' },
  { key: 'tag', label: '#Tags', color: 'bg-purple-500' },
  { key: 'task', label: 'Tasks', color: 'bg-amber-500' },
  { key: 'skill', label: 'Skills', color: 'bg-emerald-500' },
  { key: 'roadmap', label: 'Roadmaps', color: 'bg-orange-500' },
]

export const VaultGraphCanvas = ({
  containerRef,
  fgRef,
  dims,
  graphData,
  isDark,
  selectedNode,
  hoveredNodeId,
  activeNote,
  notes = [],
  renderedMarkdown,
  markdownComponents,
  graphSearch = '',
  onGraphSearchChange,
  visibleTypes = {},
  onToggleType,
  showOrphans = true,
  onToggleOrphans,
  localFocusId = null,
  onToggleLocalFocus,
  onNodeClick,
  onNodeHover,
  onCloseSelected,
  onZoomBy,
  onFitGraph,
  onOpenNoteEditor,
  onOpenNoteById,
  onOpenBacklink,
  onOpenSkill,
  onOpenTaskFolder,
}) => {
  const focusId = hoveredNodeId || selectedNode?.id || null
  const neighborSet = focusId ? (graphData.neighborMap?.get(focusId) || new Set()) : new Set()
  const hasSearch = Boolean(graphSearch.trim())
  const matchingIds = graphData.matchingIds || new Set()
  const stats = graphData.stats || {
    nodes: graphData.nodes?.length || 0,
    links: graphData.links?.length || 0,
    orphans: 0,
  }

  const taggedNotes = selectedNode?.type === 'tag'
    ? notes.filter((n) =>
        Array.isArray(n.tags) &&
        n.tags.some((t) => String(t).trim().replace(/^#/, '').toLowerCase() === String(selectedNode.entity_id).toLowerCase())
      )
    : []

  const getEndpointId = (endpoint) => (typeof endpoint === 'object' ? endpoint?.id : endpoint)

  const isNodeHighlighted = (nodeId) => {
    if (focusId) return nodeId === focusId || neighborSet.has(nodeId)
    if (hasSearch) return matchingIds.has(nodeId)
    return true
  }

  return (
    <div
      ref={containerRef}
      className="vault-canvas-bg overflow-hidden relative flex-1 w-full min-w-0 min-h-[420px]"
    >
      {/* Top-Left Simple Filter Bar */}
      <div className="absolute top-3.5 left-3.5 z-10 max-w-[calc(100%-2rem)]">
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-card/90 backdrop-blur-md border border-border shadow-xs">
          {FILTER_GROUPS.map((grp) => {
            const active = visibleTypes[grp.key] !== false
            return (
              <button
                key={grp.key}
                type="button"
                onClick={() => onToggleType?.(grp.key)}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-all ${
                  active
                    ? 'text-foreground bg-secondary/70 hover:bg-secondary'
                    : 'text-muted-foreground/50 line-through hover:text-muted-foreground'
                }`}
                title={`Toggle ${grp.label}`}
              >
                <span className={`w-2 h-2 rounded-full ${grp.color} ${active ? 'opacity-100' : 'opacity-30'}`} />
                <span>{grp.label}</span>
              </button>
            )
          })}

          <span className="h-3.5 w-px bg-border mx-0.5" />

          <button
            type="button"
            onClick={() => onToggleOrphans?.()}
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
              showOrphans
                ? 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                : 'bg-orange-500/15 text-orange-600 dark:text-orange-400'
            }`}
            title="Show or hide unlinked notes"
          >
            {showOrphans ? 'Hide Unlinked' : 'Unlinked Hidden'}
          </button>

          <span className="h-3.5 w-px bg-border mx-0.5" />

          <div className="relative flex items-center">
            <Search className="w-3 h-3 text-muted-foreground absolute left-2 pointer-events-none" />
            <input
              type="text"
              value={graphSearch}
              onChange={(e) => onGraphSearchChange?.(e.target.value)}
              placeholder="Find..."
              aria-label="Find node"
              className="w-28 sm:w-36 h-6 pl-6 pr-5 rounded-full bg-secondary/60 border border-transparent focus:border-orange-500/40 text-[11px] text-foreground placeholder:text-muted-foreground outline-none transition-colors"
            />
            {hasSearch && (
              <button
                type="button"
                onClick={() => onGraphSearchChange?.('')}
                className="absolute right-1.5 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {localFocusId && (
            <button
              type="button"
              onClick={() => onToggleLocalFocus?.(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-600 text-white hover:bg-orange-700 transition-colors"
              title="Exit local 1-hop view"
            >
              <Focus className="w-3 h-3" />
              <span>1-hop ×</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Zoom Controls + Stats Pill */}
      <div className="absolute bottom-3.5 left-3.5 z-10 flex flex-wrap items-center gap-2">
        {graphData.nodes.length > 0 && (
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-card/90 backdrop-blur-md border border-border shadow-sm">
            <button
              type="button"
              onClick={() => onZoomBy(1.25)}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onZoomBy(0.8)}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onFitGraph}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              title="Fit graph to screen"
              aria-label="Fit graph to screen"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="px-3 py-1.5 rounded-full bg-card/85 backdrop-blur-md border border-border text-[11px] font-medium text-muted-foreground shadow-2xs">
          <span className="font-semibold text-foreground">{stats.nodes}</span> nodes ·{' '}
          <span className="font-semibold text-foreground">{stats.links}</span> links ·{' '}
          <span>{stats.orphans} unlinked</span>
        </div>
      </div>

      {graphData.nodes.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center p-6">
          <div className="w-12 h-12 rounded-2xl bg-card border border-border flex items-center justify-center mb-3 shadow-xs">
            <BookOpen className="w-6 h-6 text-orange-500" />
          </div>
          <p className="text-sm font-bold text-foreground">No visible nodes match these filters</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm leading-relaxed">
            Toggle filters above or switch to Notes to create your first markdown note.
          </p>
        </div>
      ) : (
        <div className="absolute inset-0">
          <ForceGraph2D
            ref={fgRef}
            width={dims.width}
            height={dims.height}
            graphData={graphData}
            nodeRelSize={5}
            minZoom={0.4}
            maxZoom={2.5}
            cooldownTicks={90}
            onEngineStop={onFitGraph}
            nodeLabel={(n) => `${n.label} (${n.type}${n.progress != null ? ` • ${n.progress}%` : ''})`}
            linkColor={(l) => {
              if (focusId) {
                const src = getEndpointId(l.source)
                const tgt = getEndpointId(l.target)
                const connected = src === focusId || tgt === focusId
                if (connected) return isDark ? 'rgba(251,146,60,0.8)' : 'rgba(234,88,12,0.75)'
                return isDark ? 'rgba(148,163,184,0.06)' : 'rgba(100,116,139,0.07)'
              }
              return isDark ? 'rgba(148,163,184,0.34)' : 'rgba(100,116,139,0.32)'
            }}
            linkWidth={(l) => {
              if (!focusId) return 1.1
              const src = getEndpointId(l.source)
              const tgt = getEndpointId(l.target)
              return src === focusId || tgt === focusId ? 2 : 0.7
            }}
            linkDirectionalArrowLength={3.5}
            linkDirectionalArrowRelPos={1}
            onNodeClick={onNodeClick}
            onNodeHover={onNodeHover}
            nodeCanvasObject={(node, ctx, globalScale) => {
              const isFocus = node.id === focusId
              const isNeighbor = Boolean(focusId && neighborSet.has(node.id))
              const highlighted = isNodeHighlighted(node.id)
              const radius = Math.sqrt(Math.max(1, node.val || 5)) * 4.3
              const fill = isFocus ? '#ea580c' : node.color || '#6366f1'

              ctx.save()
              ctx.globalAlpha = highlighted ? 1 : 0.16

              if (isFocus || (hasSearch && matchingIds.has(node.id))) {
                ctx.beginPath()
                ctx.arc(node.x, node.y, radius + 4 / globalScale, 0, 2 * Math.PI)
                ctx.fillStyle = 'rgba(234, 88, 12, 0.22)'
                ctx.fill()
              }

              ctx.beginPath()
              ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI)
              ctx.fillStyle = fill
              ctx.fill()
              ctx.lineWidth = (isFocus || isNeighbor ? 2 : 1.3) / globalScale
              ctx.strokeStyle = isDark ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.95)'
              ctx.stroke()

              const showLabel = isFocus || isNeighbor || (hasSearch && matchingIds.has(node.id)) || globalScale >= 0.7
              if (showLabel) {
                const raw = node.label || ''
                const label = !isFocus && raw.length > 24 ? `${raw.slice(0, 23)}…` : raw
                const fontSize = Math.min(12, Math.max(11 / globalScale, 4.5))
                ctx.font = `${isFocus ? '700 ' : '500 '}${fontSize}px Plus Jakarta Sans, Sans-Serif`
                const textW = ctx.measureText(label).width
                const padX = 5 / globalScale
                const padY = 2.5 / globalScale
                const boxW = textW + padX * 2
                const boxH = fontSize + padY * 2
                const labelY = node.y + radius + 5 / globalScale

                ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)'
                ctx.beginPath()
                if (ctx.roundRect) {
                  ctx.roundRect(node.x - boxW / 2, labelY, boxW, boxH, 4 / globalScale)
                } else {
                  ctx.rect(node.x - boxW / 2, labelY, boxW, boxH)
                }
                ctx.fill()

                ctx.textAlign = 'center'
                ctx.textBaseline = 'middle'
                ctx.fillStyle = isFocus ? '#ea580c' : isDark ? '#e2e8f0' : '#1e293b'
                ctx.fillText(label, node.x, labelY + boxH / 2)
              }

              ctx.restore()
            }}
          />
        </div>
      )}

      {selectedNode && (
        <div className="absolute top-3.5 right-3.5 bottom-3.5 w-96 sm:w-[440px] max-w-[calc(100%-1.75rem)] z-20 card-surface p-5 flex flex-col gap-3.5 shadow-2xl bg-card/95 backdrop-blur-xl">
          <div className="flex items-center justify-between pb-2.5 border-b border-border shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-orange-500 flex items-center gap-1.5">
              {selectedNode.type === 'tag' && <Hash className="w-3 h-3" />}
              {selectedNode.type}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleLocalFocus?.(selectedNode.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  localFocusId === selectedNode.id
                    ? 'bg-orange-600 text-white'
                    : 'bg-secondary/80 text-muted-foreground hover:text-foreground'
                }`}
                title="Isolate 1-hop local graph for this node"
              >
                <Eye className="w-3 h-3" />
                <span>{localFocusId === selectedNode.id ? 'Full Graph' : '1-hop'}</span>
              </button>
              <button
                type="button"
                onClick={onCloseSelected}
                aria-label="Close node preview"
                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-1">
            <h3 className="text-lg font-bold text-foreground leading-snug">{selectedNode.label}</h3>

            {selectedNode.type === 'note' && activeNote ? (
              <>
                <p className="text-[11px] font-mono text-muted-foreground truncate">{activeNote.file_path}</p>
                <div className="vault-markdown text-sm">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                    {renderedMarkdown || stripFrontmatter(activeNote.content || activeNote.excerpt || '')}
                  </ReactMarkdown>
                </div>
                {activeNote.backlinks?.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-border/70">
                    <span className="text-[11px] font-bold text-muted-foreground flex items-center gap-1">
                      <Link2 className="w-3 h-3" /> Backlinks ({activeNote.backlinks.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeNote.backlinks.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onOpenBacklink(b.id)}
                          className="px-2.5 py-1 rounded-lg bg-secondary text-xs hover:text-orange-500 transition-colors"
                        >
                          [[{b.title}]]
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : selectedNode.type === 'tag' ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  {taggedNotes.length} note{taggedNotes.length === 1 ? '' : 's'} tagged with <strong>{selectedNode.label}</strong>
                </p>
                <div className="space-y-1.5">
                  {taggedNotes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onOpenNoteById?.(n.id)}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-secondary/60 hover:bg-secondary border border-border text-xs font-medium text-foreground text-left transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span className="truncate">{n.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              selectedNode.progress != null && (
                <p className="text-xs text-muted-foreground">
                  Mastery: <strong>{selectedNode.progress}%</strong> ({selectedNode.status})
                </p>
              )
            )}
          </div>

          <div className="pt-2 border-t border-border flex gap-2 shrink-0">
            {selectedNode.type === 'note' && activeNote && (
              <button
                type="button"
                onClick={onOpenNoteEditor}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-all shadow-xs"
              >
                <span>Open in Notes Editor</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {selectedNode.type === 'skill' && onOpenSkill && (
              <button
                type="button"
                onClick={() => onOpenSkill(selectedNode.entity_id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-all shadow-xs"
              >
                <span>Open Skill Detail</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {selectedNode.type === 'task' && selectedNode.vault_folder && (
              <button
                type="button"
                onClick={() => onOpenTaskFolder(selectedNode)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-all shadow-xs"
              >
                <span>Open Study Folder</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default VaultGraphCanvas
