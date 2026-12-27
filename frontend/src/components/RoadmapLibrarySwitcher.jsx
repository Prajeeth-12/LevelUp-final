import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Compass, Sparkles, Zap, Plus, Trash2, ChevronDown } from 'lucide-react'

export const RoadmapLibrarySwitcher = ({
  roadmaps = [],
  activeRoadmapId,
  onSwitchRoadmap,
  onDeleteRoadmap,
  loading = false,
}) => {
  const navigate = useNavigate()
  const [showAddMenu, setShowAddMenu] = useState(false)

  if (!roadmaps || roadmaps.length === 0) return null

  const activeRm = roadmaps.find((r) => r.id === activeRoadmapId || r.is_active) || roadmaps[0]

  return (
    <div className="bg-card rounded-2xl border border-border px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="w-8 h-8 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
          <Compass className="w-4 h-4" />
        </div>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-xs font-bold text-muted-foreground shrink-0 hidden sm:inline">
            Roadmap ({roadmaps.length}):
          </span>
          <select
            aria-label="Select active learning roadmap"
            value={activeRm?.id || ''}
            disabled={loading}
            onChange={(e) => {
              if (e.target.value && e.target.value !== activeRm?.id) {
                onSwitchRoadmap(e.target.value)
              }
            }}
            className="h-9 px-3 rounded-xl bg-secondary/60 border border-border text-xs font-bold text-foreground max-w-xs sm:max-w-md outline-none cursor-pointer truncate"
          >
            {roadmaps.map((rm) => {
              const title = rm.title || rm.career_decision?.career || 'Learning Roadmap'
              const phases = rm.learning_roadmap?.roadmap?.length || 0
              return (
                <option key={rm.id} value={rm.id}>
                  {title} ({phases} phases)
                </option>
              )
            })}
          </select>

          {roadmaps.length > 1 && activeRm?.id && (
            <button
              type="button"
              onClick={() => onDeleteRoadmap?.(activeRm.id)}
              title="Delete active roadmap"
              className="p-2 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setShowAddMenu((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-all shadow-2xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Roadmap</span>
          <ChevronDown className={`w-3 h-3 transition-transform ${showAddMenu ? 'rotate-180' : ''}`} />
        </button>

        <AnimatePresence>
          {showAddMenu && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setShowAddMenu(false)} />
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-2 w-56 bg-card rounded-xl shadow-xl border border-border p-1.5 z-30 space-y-1"
              >
                <button
                  type="button"
                  onClick={() => { setShowAddMenu(false); navigate('/planner?tab=path') }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium hover:bg-secondary rounded-lg transition-colors text-left"
                >
                  <Sparkles className="w-4 h-4 text-blue-500" />
                  <div>
                    <div className="font-semibold text-foreground">AI Study Path</div>
                    <div className="text-[10px] text-muted-foreground">Gap-aware AI goal mapping</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => { setShowAddMenu(false); navigate('/planner') }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium hover:bg-secondary rounded-lg transition-colors text-left"
                >
                  <Zap className="w-4 h-4 text-emerald-500" />
                  <div>
                    <div className="font-semibold text-foreground">JD Skill Gap Analyzer</div>
                    <div className="text-[10px] text-muted-foreground">Resume &amp; JD benchmark</div>
                  </div>
                </button>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

export default RoadmapLibrarySwitcher
