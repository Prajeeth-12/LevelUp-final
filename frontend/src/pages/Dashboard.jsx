import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, BookOpen, Calendar, CheckCircle2, Compass, FileText, Flame, Layers3, ListTodo, Loader2, Network, Plus, Sparkles, Target, Zap,
} from 'lucide-react'
import { AppShell } from '../components/layout/AppShell'
import { useSkills } from '../contexts/SkillContext'
import { useTasks } from '../contexts/TaskContext'
import { getEffectiveUser } from '../firebase'
import { useRoadmap } from '../contexts/RoadmapContext'
import { v1Api } from '../services/v1Api'
import CareerMatchCard from '../components/CareerMatchCard'
import RoadmapView from '../components/RoadmapView'
import RoadmapLibrarySwitcher from '../components/RoadmapLibrarySwitcher'

const PRIORITY_CONFIG = {
  HIGH: { label: 'High', cls: 'priority-high' },
  MEDIUM: { label: 'Medium', cls: 'priority-medium' },
  LOW: { label: 'Low', cls: 'priority-low' },
}

const formatRelativeDate = (iso) => {
  if (!iso) return null
  const d = new Date(iso)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  d.setHours(0, 0, 0, 0)
  const diff = Math.floor((d - today) / 86400000)
  if (diff < -1) return { label: `${Math.abs(diff)}d overdue`, cls: 'text-destructive font-medium' }
  if (diff === -1) return { label: 'Yesterday', cls: 'text-orange-600 dark:text-orange-400 font-medium' }
  if (diff === 0) return { label: 'Today', cls: 'text-orange-600 dark:text-orange-400 font-medium' }
  if (diff === 1) return { label: 'Tomorrow', cls: 'text-muted-foreground' }
  return { label: `In ${diff}d`, cls: 'text-muted-foreground' }
}

const QuickTaskRow = ({ task, onToggle, isFocus }) => {
  const isDone = task.status === 'COMPLETED'
  const pCfg = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.MEDIUM
  const date = formatRelativeDate(task.deadline)

  return (
    <div className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 overflow-hidden transition-all ${
      isFocus
        ? 'border-orange-500/30 bg-orange-500/5 hover:border-orange-500/50'
        : 'border-border bg-card/70 hover:bg-secondary/40'
    } ${isDone ? 'opacity-60' : ''}`}>
      <button
        type="button"
        onClick={() => onToggle(task)}
        className={`check-box shrink-0 ${isDone ? 'checked' : ''}`}
        role="checkbox"
        aria-checked={isDone}
        aria-label={isDone ? 'Mark task incomplete' : 'Mark task complete'}
      >
        {isDone && <CheckCircle2 className="w-3 h-3 text-white" />}
      </button>

      <div className="flex-1 min-w-0 overflow-hidden">
        <div className="flex items-center gap-1.5 min-w-0">
          {isFocus && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400 shrink-0">
              <Flame className="w-3 h-3" /> Focus
            </span>
          )}
          <p className={`text-sm font-medium truncate min-w-0 ${isDone ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
            {task.title}
          </p>
        </div>
        {(date || task.estimated_minutes) && (
          <div className="flex items-center gap-1.5 text-[11px] mt-0.5 text-muted-foreground truncate">
            {date && <span className={date.cls}>{date.label}</span>}
            {date && task.estimated_minutes ? <span>•</span> : null}
            {task.estimated_minutes ? <span>{task.estimated_minutes}m</span> : null}
          </div>
        )}
      </div>

      <span className={`${pCfg.cls} shrink-0 whitespace-nowrap`} title={pCfg.label}>{pCfg.label}</span>
    </div>
  )
}

const Dashboard = () => {
  const navigate = useNavigate()
  const currentUser = getEffectiveUser()
  const { skills = [], loading: skillsLoading } = useSkills()
  const { tasks = [], updateTask, createTask, loading: tasksLoading } = useTasks()
  const {
    roadmaps = [],
    roadmap,
    activeRoadmapId,
    loading: roadmapLoading,
    refreshRoadmap,
    switchRoadmap,
    deleteRoadmap,
  } = useRoadmap()

  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [addingTask, setAddingTask] = useState(false)
  const [notes, setNotes] = useState([])

  useEffect(() => {
    let active = true
    v1Api.listVaultNotes().then((list) => {
      if (active && Array.isArray(list)) setNotes(list)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  const rawName = currentUser?.displayName || currentUser?.email?.split('@')[0] || 'there'
  const firstName = rawName.split(/[.\s_+]/)[0] || rawName

  const greeting = (() => {
    const h = new Date().getHours()
    if (h < 12) return 'Good morning'
    if (h < 18) return 'Good afternoon'
    return 'Good evening'
  })()

  const metrics = useMemo(() => {
    const completedSkills = skills.filter((s) => s.status === 'COMPLETED').length
    const inProgressSkills = skills.filter((s) => s.status === 'IN_PROGRESS').length
    const openTasks = tasks.filter((t) => t.status !== 'COMPLETED')
    const overallProgress = skills.length
      ? Math.round(skills.reduce((sum, s) => sum + (s.progress || 0), 0) / skills.length)
      : 0

    const priorityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 }
    const sortedOpen = openTasks.slice().sort((a, b) => {
      const activeA = a.status === 'IN_PROGRESS' ? 0 : 1
      const activeB = b.status === 'IN_PROGRESS' ? 0 : 1
      if (activeA !== activeB) return activeA - activeB
      const pDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2)
      if (pDiff !== 0) return pDiff
      return (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31')
    })

    return {
      completedSkills,
      inProgressSkills,
      openTaskCount: openTasks.length,
      overallProgress,
      displayTasks: sortedOpen.slice(0, 6),
      topFocusId: sortedOpen[0]?.id || null,
    }
  }, [skills, tasks])

  const handleToggleTask = async (task) => {
    const next = task.status === 'COMPLETED' ? 'IN_PROGRESS' : 'COMPLETED'
    await updateTask(task.id, { ...task, status: next })
  }

  const handleQuickAdd = async (e) => {
    e.preventDefault()
    if (!newTaskTitle.trim()) return
    setAddingTask(true)
    try {
      await createTask({ title: newTaskTitle.trim(), priority: 'MEDIUM', status: 'NOT_STARTED' })
      setNewTaskTitle('')
    } finally {
      setAddingTask(false)
    }
  }

  const loading = skillsLoading || tasksLoading

  return (
    <AppShell>
      <div className="page-container animate-fade-slide-in space-y-6">
        {/* ── Clean Greeting Bar ─────────────────────────────────────────── */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-orange-600 dark:text-orange-400">
              {greeting}, {firstName}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1">
              Ready to <span className="layrs-editorial text-orange-600 dark:text-orange-400">level up</span> today?
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/planner')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white transition-all shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{roadmap ? 'Open Planner' : 'Create Study Plan'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/graph')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold bg-secondary hover:bg-secondary/80 text-foreground border border-border transition-all"
            >
              <Network className="w-3.5 h-3.5 text-indigo-500" />
              <span>Vault &amp; Graph</span>
            </button>
          </div>
        </section>

        {/* ── 4 Balanced Overview Cards ──────────────────────────────────── */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => navigate('/planner')}
            className="card-surface p-4 text-left hover:border-orange-500/40 transition-all group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Roadmap</span>
              <Compass className="w-4 h-4 text-orange-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="mt-2 text-base sm:text-lg font-bold text-foreground truncate">
              {roadmap?.title || 'Not started'}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {roadmap ? `${roadmaps.length} saved plan${roadmaps.length === 1 ? '' : 's'}` : 'Build your path'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/tasks')}
            className="card-surface p-4 text-left hover:border-orange-500/40 transition-all group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Open Tasks</span>
              <ListTodo className="w-4 h-4 text-amber-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="mt-2 text-2xl font-bold text-foreground font-mono">
              {metrics.openTaskCount}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              In your Kanban queue
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/portfolio')}
            className="card-surface p-4 text-left hover:border-orange-500/40 transition-all group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Skill Readiness</span>
              <Layers3 className="w-4 h-4 text-emerald-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="mt-2 text-2xl font-bold text-foreground font-mono">
              {metrics.overallProgress}%
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {metrics.completedSkills} mastered · {metrics.inProgressSkills} active
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/graph')}
            className="card-surface p-4 text-left hover:border-orange-500/40 transition-all group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Cloud Notes</span>
              <BookOpen className="w-4 h-4 text-indigo-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="mt-2 text-2xl font-bold text-foreground font-mono">
              {notes.length}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Synced to Knowledge Graph
            </div>
          </button>
        </section>

        {/* ── Clean 2-Column Workspace ────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Roadmap Focus */}
          <div className="lg:col-span-7 min-w-0 space-y-5">
            {roadmapLoading ? (
              <div className="card-surface flex items-center justify-center py-20">
                <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
              </div>
            ) : roadmap || (roadmaps && roadmaps.length > 0) ? (
              <div className="space-y-5 animate-fade-in">
                <RoadmapLibrarySwitcher
                  roadmaps={roadmaps}
                  activeRoadmapId={activeRoadmapId}
                  onSwitchRoadmap={switchRoadmap}
                  onDeleteRoadmap={deleteRoadmap}
                  loading={roadmapLoading}
                />

                {roadmap?.career_decision && (
                  <CareerMatchCard careerDecision={roadmap.career_decision} />
                )}

                {roadmap && (
                  <RoadmapView roadmap={roadmap} onRefresh={refreshRoadmap} />
                )}
              </div>
            ) : (
              <div className="card-surface p-8 sm:p-10 text-center flex flex-col items-center justify-center min-h-[320px]">
                <div className="w-12 h-12 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center mb-4">
                  <Target className="w-6 h-6 text-orange-500" />
                </div>
                <h2 className="text-lg font-bold text-foreground">Start your personalized roadmap</h2>
                <p className="text-sm text-muted-foreground mt-1.5 max-w-md leading-relaxed">
                  Generate a step-by-step AI learning path or run a skill gap check against your target role.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
                  <button
                    type="button"
                    onClick={() => navigate('/planner?tab=path')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white transition-all shadow-xs"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>AI Study Path</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/planner')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-bold bg-secondary hover:bg-secondary/80 text-foreground border border-border transition-all"
                  >
                    <Zap className="w-4 h-4 text-orange-500" />
                    <span>Skill Gap Analyzer</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Unified Tasks + Recent Notes */}
          <div className="lg:col-span-5 min-w-0 space-y-5">
            <div className="card-surface p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-orange-500" />
                    Up Next
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span>Board</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <form onSubmit={handleQuickAdd} className="flex gap-2">
                <input
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add a study task..."
                  className="flex-1 min-w-0 h-10 px-3.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-orange-500/50 transition-colors"
                />
                <button
                  type="submit"
                  disabled={addingTask || !newTaskTitle.trim()}
                  className="h-10 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white transition-all flex items-center justify-center"
                  aria-label="Add task"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>

              {loading ? (
                <div className="space-y-2">
                  {[...Array(3)].map((_, i) => <div key={i} className="skeleton h-12" />)}
                </div>
              ) : metrics.displayTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">
                  All clear—add a task above or extract checklists from your notes.
                </p>
              ) : (
                <div className="space-y-2">
                  {metrics.displayTasks.map((task) => (
                    <QuickTaskRow
                      key={task.id}
                      task={task}
                      onToggle={handleToggleTask}
                      isFocus={task.id === metrics.topFocusId}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="card-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-500" />
                  Recent Vault Notes
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/graph')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {notes.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">
                  No notes yet. Save notes in Vault or clip pages via Gemini MCP.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {notes.slice(0, 4).map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => navigate(`/graph?note=${encodeURIComponent(note.id)}`)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-secondary/40 hover:bg-secondary border border-border/70 text-left transition-colors"
                    >
                      <span className="text-xs font-semibold text-foreground truncate">{note.title}</span>
                      <span className="text-[11px] font-mono text-muted-foreground truncate shrink-0 max-w-[140px]">
                        {note.file_path}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  )
}

export default Dashboard
