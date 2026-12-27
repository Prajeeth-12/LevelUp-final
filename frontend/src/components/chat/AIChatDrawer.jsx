import React, { useState, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import {
  Sparkles, Send, Square, X, RotateCcw, Bot, User,
  CheckCircle2, RefreshCw, Mic, Copy,
  Volume2, VolumeX, Check, Paperclip, ShieldCheck, Globe, EyeOff,
  PanelLeft, PanelRight, Maximize2, Minimize2
} from 'lucide-react'
import { useTasks } from '../../contexts/TaskContext'
import { useSkills } from '../../contexts/SkillContext'
import { useRoadmap } from '../../contexts/RoadmapContext'
import { useGoals } from '../../contexts/GoalContext'
import { sendChatMessage, streamChatMessage } from '../../services/aiService'
import { v1Api } from '../../services/v1Api'
import { getEffectiveUser } from '../../firebase'
import { ChatMessageRenderer } from './ChatMessageRenderer'

const PAGE_META = {
  home: {
    label: 'Dashboard',
    prompts: [
      { label: 'Summarize workspace', prompt: 'Summarize what I have across my tasks, skills, roadmap, and Cloud Vault notes.' },
      { label: 'Audit skill gaps', prompt: 'Check my tracked skills and latest JD gap analysis and tell me what to focus on next.' },
      { label: 'Plan today\'s focus', prompt: 'Pick my top 2 open tasks for today and explain why.' },
      { label: 'Quiz from my notes', prompt: 'Give me 2 short quiz questions strictly from my Cloud Vault notes.' },
    ],
  },
  graph: {
    label: 'Graph & Vault',
    prompts: [
      { label: 'Summarize Vault notes', prompt: 'Search and summarize my Cloud Vault notes with key takeaways.' },
      { label: 'Extract tasks from notes', prompt: 'Check my Vault notes and extract checklist items into study tasks.' },
      { label: 'Quiz me from notes', prompt: 'Read my top Cloud Vault note and give me 2 short quiz questions.' },
      { label: 'Auto-link notes', prompt: 'Check my Vault notes and stage [[WikiLinks]] across related notes.' },
    ],
  },
  tasks: {
    label: 'Tasks Board',
    prompts: [
      { label: 'Prioritize open tasks', prompt: 'Prioritize my open tasks for today and stage status updates if needed.' },
      { label: 'Add study task', prompt: 'Add a high-priority task for tomorrow: Review my open skill gaps, ETD 45 minutes.' },
      { label: 'Break down In Progress', prompt: 'Break down my In Progress tasks into smaller actionable steps.' },
      { label: 'Summarize board', prompt: 'Summarize my Kanban board and highlight high-priority items.' },
    ],
  },
  planner: {
    label: 'Planner',
    prompts: [
      { label: 'Review roadmap & gaps', prompt: 'Review my active roadmap phases and latest JD skill gaps.' },
      { label: 'Next phase tasks', prompt: 'Suggest 2 tasks for the next phase of my active roadmap.' },
      { label: 'Weekly study pacing', prompt: 'Suggest how to pace my active roadmap across this week.' },
      { label: 'Update phase status', prompt: 'Which roadmap phase am I on right now?' },
    ],
  },
  'skills & portfolio': {
    label: 'Skills & Portfolio',
    prompts: [
      { label: 'Audit skill gaps', prompt: 'Audit my tracked skills and latest JD gap analysis to tell me what to level up next.' },
      { label: 'Suggest skill practice', prompt: 'Create a concrete practice task for my lowest-progress skill.' },
      { label: 'Check Vault coverage', prompt: 'Which of my tracked skills are missing Cloud Vault notes?' },
      { label: 'Highlight strengths', prompt: 'Summarize my portfolio readiness from my skills and completed tasks.' },
    ],
  },
  portfolio: {
    label: 'Skills & Portfolio',
    prompts: [
      { label: 'Audit skill gaps', prompt: 'Audit my tracked skills and latest JD gap analysis to tell me what to level up next.' },
      { label: 'Suggest skill practice', prompt: 'Create a concrete practice task for my lowest-progress skill.' },
      { label: 'Check Vault coverage', prompt: 'Which of my tracked skills are missing Cloud Vault notes?' },
      { label: 'Highlight strengths', prompt: 'Summarize my portfolio readiness from my skills and completed tasks.' },
    ],
  },
}

const getInitialWelcome = (pageLabel) => ([
  {
    id: 'welcome',
    role: 'assistant',
    content: `LevelUP Workspace Copilot docked alongside **${pageLabel}**. Ask me to manage your **Tasks**, search or update your **Cloud Vault notes**, or track your **JD Skill Gaps & Roadmap**.`,
    suggestedFollowUps: [],
    pendingActions: [],
    actionsExecuted: []
  }
])

const getLocalChatKey = (uid) => `levelup_chat_history_${uid || 'guest'}`

export const AIChatDrawer = ({
  isOpen,
  onClose,
  currentRoute = '/dashboard',
  pageName = 'home',
  panelWidth = 400,
  onPanelWidthChange,
  dockSide = 'right',
  onDockSideChange,
  sidebarOffset = 'var(--sidebar-w)',
  isDesktop = true,
  isResizing = false,
  onResizingChange,
}) => {
  const { tasks, createTask, updateTask, moveToStatus, setTaskPriority, deleteTask, refreshTasks } = useTasks()
  const { skills, createSkill, updateSkill, updateSkillSubskills } = useSkills()
  const { addGoal } = useGoals()
  const { roadmap, refreshRoadmap } = useRoadmap()

  const pageMeta = PAGE_META[pageName] || {
    label: pageName ? pageName.charAt(0).toUpperCase() + pageName.slice(1) : 'Workspace',
    prompts: PAGE_META.home.prompts,
  }

  const [messages, setMessages] = useState(() => getInitialWelcome(pageMeta.label))
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [imageAttachment, setImageAttachment] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [includePageContext, setIncludePageContext] = useState(true)
  const [vaultNotes, setVaultNotes] = useState([])
  const [copiedId, setCopiedId] = useState(null)

  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const fileInputRef = useRef(null)
  const recognitionRef = useRef(null)
  const abortControllerRef = useRef(null)

  // Auto scroll to bottom cleanly without jitter during token streaming
  const scrollToBottom = (behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior })
  }

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus()
        scrollToBottom('auto')
      }, 120)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    scrollToBottom(loading ? 'auto' : 'smooth')
  }, [messages.length, loading])

  // Auto-resize multi-line prompt textarea cleanly
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(128, Math.max(40, el.scrollHeight))}px`
  }, [input])

  // Load chat history (localStorage immediate + /api/v1/chat/history cloud sync)
  useEffect(() => {
    if (!isOpen || historyLoaded) return
    const uid = getEffectiveUser()?.uid
    if (!uid) { setHistoryLoaded(true); return }

    let hasLocal = false
    try {
      const localRaw = localStorage.getItem(getLocalChatKey(uid))
      if (localRaw) {
        const parsed = JSON.parse(localRaw)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed)
          hasLocal = true
        }
      }
    } catch {}

    v1Api.getChatHistory()
      .then((res) => {
        const saved = res?.messages
        if (!hasLocal && Array.isArray(saved) && saved.length > 0) setMessages(saved)
        setHistoryLoaded(true)
      })
      .catch(() => setHistoryLoaded(true))
  }, [isOpen, historyLoaded])

  // Fetch Cloud Vault summaries whenever the side panel opens or route changes
  useEffect(() => {
    if (!isOpen || !includePageContext) return
    v1Api.listVaultNotes()
      .then((notes) => setVaultNotes(Array.isArray(notes) ? notes : []))
      .catch(() => {})
  }, [isOpen, includePageContext, currentRoute])

  // Save chat history cleanly (localStorage + /api/v1/chat/history BlobStore)
  useEffect(() => {
    if (!historyLoaded || messages.length <= 1) return
    const uid = getEffectiveUser()?.uid
    if (!uid) return
    const timer = setTimeout(() => {
      const compact = messages.slice(-40).map(m => ({
        id: m.id,
        role: m.role,
        content: m.content,
        suggestedFollowUps: m.suggestedFollowUps || [],
        pendingActions: m.pendingActions || [],
        actionsExecuted: m.actionsExecuted || [],
      }))
      try { localStorage.setItem(getLocalChatKey(uid), JSON.stringify(compact)) } catch {}
      v1Api.saveChatHistory(compact).catch(() => {})
    }, 250)
    return () => clearTimeout(timer)
  }, [messages, historyLoaded])

  // Speech Synthesis Helper
  const speakText = (text) => {
    if (!voiceEnabled || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    
    // Clean markdown symbols for natural speech
    const cleanSpeech = text
      .replace(/[*#`_~]/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\n+/g, '. ')

    const utterance = new SpeechSynthesisUtterance(cleanSpeech)
    utterance.rate = 1.05
    utterance.pitch = 1.0
    utterance.onstart = () => setIsSpeaking(true)
    utterance.onend = () => setIsSpeaking(false)
    utterance.onerror = () => setIsSpeaking(false)

    window.speechSynthesis.speak(utterance)
  }

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      setIsSpeaking(false)
    }
  }

  // Stop audio + recognition when drawer closes (backdrop dismiss, header X, etc.)
  useEffect(() => {
    if (!isOpen) {
      stopSpeaking()
      recognitionRef.current?.stop()
      setIsRecording(false)
    }
  }, [isOpen])

  // Cleanup on unmount — prevent audio/mic/stream leaking after component is destroyed
  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    recognitionRef.current?.stop()
    abortControllerRef.current?.abort()
  }, [])

  // Speech Recognition (Voice Input)
  const toggleRecording = () => {
    if (isRecording) {
      recognitionRef.current?.stop()
      setIsRecording(false)
      return
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('Speech recognition is not supported in this browser. Please use Chrome or Edge.')
      return
    }

    try {
      const recognition = new SpeechRecognition()
      recognition.continuous = false
      recognition.interimResults = true
      recognition.lang = 'en-US'

      recognition.onstart = () => setIsRecording(true)
      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map(r => r[0].transcript)
          .join('')
        setInput(transcript)
      }
      recognition.onerror = (e) => {
        console.warn('Speech recognition error:', e)
        setIsRecording(false)
      }
      recognition.onend = () => {
        setIsRecording(false)
      }

      recognitionRef.current = recognition
      recognition.start()
    } catch (e) {
      console.warn('Recognition start failed:', e)
      setIsRecording(false)
    }
  }

  // Image Upload Handling
  const handleImageFile = (f) => {
    if (!f || !f.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = (e) => {
      setImageAttachment(e.target.result)
    }
    reader.readAsDataURL(f)
  }

  const findTaskMatch = (data = {}) => {
    const needle = (data.taskTitle || '').trim().toLowerCase()
    return (
      tasks.find(t => t.id === data.taskId || t.title?.toLowerCase() === needle) ||
      (needle ? tasks.find(t => t.title?.toLowerCase().includes(needle)) : null)
    )
  }

  const findSkillMatch = (data = {}) => {
    const needle = (data.skillName || '').trim().toLowerCase()
    return (
      skills.find(s => s.id === data.skillId || s.name?.toLowerCase() === needle || s.title?.toLowerCase() === needle) ||
      (needle ? skills.find(s => (s.name || s.title || '').toLowerCase().includes(needle)) : null)
    )
  }

  // Handle action execution with Human Approval
  const executeApprovedActions = async (msgId, actionsToRun) => {
    if (!Array.isArray(actionsToRun) || actionsToRun.length === 0) return

    const executed = []
    for (const act of actionsToRun) {
      try {
        if (act.type === 'CREATE_TASK' && act.data?.title) {
          await createTask({
            title: act.data.title,
            priority: act.data.priority || 'MEDIUM',
            status: act.data.status || 'NOT_STARTED',
            deadline: act.data.deadline || '',
            estimated_minutes: act.data.estimated_minutes || null,
            notes: act.data.notes || ''
          })
          executed.push({
            type: 'CREATE_TASK',
            label: `Added Task: "${act.data.title}"`,
            details: `${act.data.priority || 'MEDIUM'} Priority${act.data.estimated_minutes ? ` • ${act.data.estimated_minutes}m ETD` : ''} • ${act.data.status === 'IN_PROGRESS' ? 'Current' : 'To Do'}`
          })
        } else if (act.type === 'UPDATE_TASK_STATUS') {
          const targetTask = findTaskMatch(act.data)
          if (targetTask) {
            await moveToStatus(targetTask.id, act.data.status || 'IN_PROGRESS')
            executed.push({
              type: 'UPDATE_TASK_STATUS',
              label: `Moved "${targetTask.title}" to ${act.data.status === 'COMPLETED' ? 'Past' : act.data.status === 'IN_PROGRESS' ? 'Current' : 'To Do'}`
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped status update: task "${act.data?.taskTitle || 'unknown'}" not found` })
          }
        } else if (act.type === 'UPDATE_TASK_PRIORITY') {
          const targetTask = findTaskMatch(act.data)
          if (targetTask) {
            await setTaskPriority(targetTask.id, act.data.priority || 'HIGH')
            executed.push({
              type: 'UPDATE_TASK_PRIORITY',
              label: `Updated "${targetTask.title}" priority to ${act.data.priority}`
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped priority update: task "${act.data?.taskTitle || 'unknown'}" not found` })
          }
        } else if (act.type === 'DELETE_TASK') {
          const targetTask = findTaskMatch(act.data)
          if (targetTask) {
            await deleteTask(targetTask.id)
            executed.push({
              type: 'DELETE_TASK',
              label: `Deleted task: "${targetTask.title}"`
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped delete: task "${act.data?.taskTitle || 'unknown'}" not found` })
          }
        } else if (act.type === 'UPDATE_SKILL_PROGRESS') {
          const targetSkill = findSkillMatch(act.data)
          if (targetSkill) {
            await updateSkill(targetSkill.id, { progress: Math.min(100, Math.max(0, act.data.progress || 0)) })
            executed.push({
              type: 'UPDATE_SKILL_PROGRESS',
              label: `Updated "${targetSkill.name || targetSkill.title}" progress to ${act.data.progress}%`
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped skill update: "${act.data?.skillName || 'unknown'}" not tracked yet` })
          }
        } else if (act.type === 'CREATE_SKILL' && act.data?.title) {
          await createSkill({
            name: act.data.title,
            category: act.data.categoryName || 'Skill Gap',
            priority: act.data.priority || 'MEDIUM',
            status: 'NOT_STARTED',
            progress: 0,
            description: act.data.description || 'Added from AI recommendations',
            subskills: act.data.subskills || []
          })
          executed.push({
            type: 'CREATE_SKILL',
            label: `Added Skill to Portfolio: "${act.data.title}"`
          })
        } else if (act.type === 'UPDATE_SKILL_SUBSKILLS' && act.data?.skillName) {
          const targetSkill = findSkillMatch(act.data)
          if (targetSkill) {
            const existing = (targetSkill.subskills || []).map((item, idx) => ({
              id: item.id || `${targetSkill.id}-${idx}`,
              title: item.title || item,
              done: Boolean(item.done),
            }))
            const completeSet = new Set((act.data.completeItems || []).map(x => String(x).trim().toLowerCase()))
            const merged = existing.map(item =>
              completeSet.has(item.title.trim().toLowerCase()) ? { ...item, done: true } : item
            )
            for (const title of (act.data.addItems || [])) {
              const cleanTitle = String(title || '').trim()
              if (cleanTitle && !merged.some(m => m.title.toLowerCase() === cleanTitle.toLowerCase())) {
                merged.push({ id: `${Date.now()}-${cleanTitle}`, title: cleanTitle, done: completeSet.has(cleanTitle.toLowerCase()) })
              }
            }
            await updateSkillSubskills(targetSkill.id, merged)
            executed.push({
              type: 'UPDATE_SKILL_SUBSKILLS',
              label: `Updated subskills for "${targetSkill.name || targetSkill.title}"`,
              details: `${merged.filter(s => s.done).length}/${merged.length} completed`,
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped subskills: skill "${act.data?.skillName}" not tracked yet` })
          }
        } else if (act.type === 'CREATE_GOAL' && act.data?.title) {
          await addGoal({
            title: act.data.title,
            targetRole: act.data.targetRole || act.data.title,
            deadline: act.data.deadline || '',
          })
          executed.push({
            type: 'CREATE_GOAL',
            label: `Added Career Goal: "${act.data.title}"`,
            details: act.data.targetRole || '',
          })
        } else if (act.type === 'UPSERT_VAULT_NOTE' && act.data?.filePath) {
          await v1Api.saveVaultNote(act.data.filePath, act.data.content || '')
          v1Api.listVaultNotes().then(n => setVaultNotes(Array.isArray(n) ? n : [])).catch(() => {})
          window.dispatchEvent(new CustomEvent('levelup:vault-updated'))
          executed.push({
            type: 'UPSERT_VAULT_NOTE',
            label: `Saved Vault Note: "${act.data.filePath}"`,
            details: 'Synced to Cloud Vault & Graph',
          })
        } else if (act.type === 'UPDATE_ROADMAP_PHASE') {
          if (!roadmap?.id) {
            executed.push({ type: 'SKIPPED', label: 'No active roadmap found to update phase' })
          } else {
            const phases = roadmap.phases || []
            const needle = (act.data?.phaseTitle || '').trim().toLowerCase()
            const matched = typeof act.data?.phaseIndex === 'number'
              ? phases.find(p => p.phase_index === act.data.phaseIndex)
              : phases.find(p => (p.title || '').toLowerCase().includes(needle))
            const idx = matched ? matched.phase_index : act.data?.phaseIndex
            if (typeof idx === 'number') {
              await v1Api.updateRoadmapPhase(roadmap.id, idx, act.data?.status || 'COMPLETED')
              await refreshRoadmap?.()
              executed.push({
                type: 'UPDATE_ROADMAP_PHASE',
                label: `Updated phase "${matched?.title || `#${idx + 1}`}" to ${act.data?.status || 'COMPLETED'}`,
              })
            } else {
              executed.push({ type: 'SKIPPED', label: `Skipped: roadmap phase "${act.data?.phaseTitle || ''}" not found` })
            }
          }
        } else if (act.type === 'EXTRACT_NOTE_TASKS') {
          const needle = (act.data?.notePathOrTitle || '').trim().toLowerCase()
          const targetNote = vaultNotes.find(n =>
            n.file_path?.toLowerCase() === needle ||
            n.title?.toLowerCase() === needle ||
            (needle && (n.file_path?.toLowerCase().includes(needle) || n.title?.toLowerCase().includes(needle)))
          )
          if (targetNote) {
            const res = await v1Api.extractNoteTasks(targetNote.id)
            await refreshTasks?.()
            executed.push({
              type: 'EXTRACT_NOTE_TASKS',
              label: `Extracted ${res?.created_count || 0} task(s) from "${targetNote.title}"`,
              details: 'Added to Kanban Tasks board',
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped extract: note "${act.data?.notePathOrTitle || ''}" not found` })
          }
        } else if (act.type === 'LINK_RELATED_NOTES') {
          const needle = (act.data?.notePathOrTitle || '').trim().toLowerCase()
          const targetNote = vaultNotes.find(n =>
            n.file_path?.toLowerCase() === needle ||
            n.title?.toLowerCase() === needle ||
            (needle && (n.file_path?.toLowerCase().includes(needle) || n.title?.toLowerCase().includes(needle)))
          )
          if (targetNote) {
            const res = await v1Api.linkRelatedNotes(targetNote.id)
            window.dispatchEvent(new CustomEvent('levelup:vault-updated'))
            executed.push({
              type: 'LINK_RELATED_NOTES',
              label: `Linked ${res?.added_links?.length || 0} related note(s) to "${targetNote.title}"`,
            })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped auto-link: note "${act.data?.notePathOrTitle || ''}" not found` })
          }
        } else if (act.type === 'UPDATE_TASK') {
          const targetTask = findTaskMatch(act.data)
          if (targetTask) {
            const patch = {}
            if (act.data.title) patch.title = act.data.title
            if (act.data.deadline) patch.deadline = act.data.deadline
            if (act.data.estimated_minutes != null) patch.estimated_minutes = Number(act.data.estimated_minutes)
            if (act.data.priority) patch.priority = act.data.priority
            if (act.data.notes != null) patch.notes = act.data.notes
            if (act.data.status) patch.status = act.data.status === 'NOT_STARTED' ? 'TODO' : act.data.status
            await updateTask(targetTask.id, patch)
            executed.push({ type: 'UPDATE_TASK', label: `Updated task "${targetTask.title}"` })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped update: task "${act.data?.taskTitle || 'unknown'}" not found` })
          }
        } else if (act.type === 'APPEND_VAULT_NOTE') {
          const needle = (act.data?.notePathOrTitle || '').trim().toLowerCase()
          const targetNote = vaultNotes.find(n =>
            n.file_path?.toLowerCase() === needle ||
            n.title?.toLowerCase() === needle ||
            (needle && (n.file_path?.toLowerCase().includes(needle) || n.title?.toLowerCase().includes(needle)))
          )
          if (targetNote) {
            const detail = await v1Api.getVaultNote(targetNote.id)
            const prev = (detail?.content || '').trimEnd()
            const nextBody = prev ? `${prev}\n\n${(act.data?.sectionMarkdown || '').trim()}\n` : `${(act.data?.sectionMarkdown || '').trim()}\n`
            await v1Api.saveVaultNote(targetNote.file_path, nextBody, detail?.source_url || null)
            v1Api.listVaultNotes().then(n => setVaultNotes(Array.isArray(n) ? n : [])).catch(() => {})
            window.dispatchEvent(new CustomEvent('levelup:vault-updated'))
            executed.push({ type: 'APPEND_VAULT_NOTE', label: `Appended notes to "${targetNote.file_path}"` })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped append: note "${act.data?.notePathOrTitle || ''}" not found` })
          }
        } else if (act.type === 'DELETE_VAULT_NOTE') {
          const needle = (act.data?.notePathOrTitle || '').trim().toLowerCase()
          const targetNote = vaultNotes.find(n => n.file_path?.toLowerCase() === needle || n.title?.toLowerCase() === needle)
          if (targetNote) {
            await v1Api.deleteVaultNote(targetNote.id)
            v1Api.listVaultNotes().then(n => setVaultNotes(Array.isArray(n) ? n : [])).catch(() => {})
            window.dispatchEvent(new CustomEvent('levelup:vault-updated'))
            executed.push({ type: 'DELETE_VAULT_NOTE', label: `Deleted Vault Note "${targetNote.file_path}"` })
          } else {
            executed.push({ type: 'SKIPPED', label: `Skipped delete: note "${act.data?.notePathOrTitle || ''}" not found` })
          }
        }
      } catch (err) {
        console.warn('Action execution error:', err)
        executed.push({
          type: 'SKIPPED',
          label: `Failed action (${act.type})`,
          details: err?.response?.data?.detail || err?.message || 'Try again',
        })
      }
    }

    // Update message state to show executed status and remove pending
    setMessages(prev => prev.map(m => {
      if (m.id === msgId) {
        return {
          ...m,
          pendingActions: [],
          actionsExecuted: [...(m.actionsExecuted || []), ...executed]
        }
      }
      return m
    }))
  }

  const dismissPendingActions = (msgId) => {
    setMessages(prev => prev.map(m => {
      if (m.id === msgId) {
        const count = m.pendingActions?.length || 0
        const dismissedNote = count > 0
          ? [{ type: 'DISMISSED', label: `Dismissed ${count} proposed change${count === 1 ? '' : 's'} — not saved` }]
          : []
        return {
          ...m,
          pendingActions: [],
          actionsExecuted: [...(m.actionsExecuted || []), ...dismissedNote],
        }
      }
      return m
    }))
  }

  const handleSendMessage = async (textToSend) => {
    const queryText = (textToSend || input).trim()
    const attachedImg = imageAttachment
    if ((!queryText && !attachedImg) || loading) return

    const userMessage = {
      id: 'usr_' + Date.now(),
      role: 'user',
      content: queryText,
      image: attachedImg
    }

    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setInput('')
    setImageAttachment(null)
    setLoading(true)

    const context = {
      includePageContext,
      currentPage: includePageContext
        ? { route: currentRoute, name: pageName, label: pageMeta.label }
        : null,
      trackedSkills: skills.map(s => ({ id: s.id, name: s.name || s.title, progress: s.progress, status: s.status })),
      tasks: tasks.map(t => ({ id: t.id, title: t.title, priority: t.priority, status: t.status, deadline: t.deadline })),
      activeRoadmap: roadmap ? {
        id: roadmap.id,
        title: roadmap.title,
        phases: (roadmap.phases || []).slice(0, 8).map(p => ({ index: p.phase_index, title: p.title, status: p.status })),
      } : null,
      vaultNotes: includePageContext
        ? vaultNotes.slice(0, 6).map(n => ({
            id: n.id,
            title: n.title,
            file_path: n.file_path,
            excerpt: (n.content_excerpt || '').slice(0, 240),
          }))
        : [],
    }

    const payload = {
      messages: nextMessages.map(m => ({ role: m.role, content: m.content, image: m.image })),
      context
    }

    const streamingMsgId = 'ai_' + Date.now()
    const streamingActions = []
    let streamingText = ''

    const controller = new AbortController()
    abortControllerRef.current = controller

    // Add a placeholder message for streaming
    setMessages(prev => [...prev, {
      id: streamingMsgId,
      role: 'assistant',
      content: '',
      suggestedFollowUps: [],
      pendingActions: [],
      actionsExecuted: [],
      isStreaming: true
    }])

    try {
      await streamChatMessage(payload, {
        signal: controller.signal,
        onToken: (token) => {
          streamingText += token
          setMessages(prev => prev.map(m =>
            m.id === streamingMsgId ? { ...m, content: streamingText } : m
          ))
        },
        onToolCall: (action) => {
          streamingActions.push(action)
        },
        onDone: (event) => {
          const allActions = (event.actions && event.actions.length > 0) ? event.actions : streamingActions
          const followUps = event.suggestedFollowUps || []
          const fallbackStop = event.aborted ? (streamingText || '*(Stopped)*') : 'Here is what I found for you!'
          setMessages(prev => {
            const updated = prev.map(m =>
              m.id === streamingMsgId
                ? { ...m, content: streamingText || fallbackStop, pendingActions: allActions, suggestedFollowUps: followUps, isStreaming: false }
                : m
            )
            const uid = getEffectiveUser()?.uid
            if (uid) {
              try {
                const compact = updated.slice(-40).map(m => ({
                  id: m.id,
                  role: m.role,
                  content: m.content,
                  suggestedFollowUps: m.suggestedFollowUps || [],
                  pendingActions: m.pendingActions || [],
                  actionsExecuted: m.actionsExecuted || [],
                }))
                localStorage.setItem(getLocalChatKey(uid), JSON.stringify(compact))
              } catch {}
            }
            return updated
          })
          if (!event.aborted && streamingText) speakText(streamingText)
        },
        onError: async (streamErr) => {
          if (streamErr?.message?.includes('HTTP 429')) {
            setMessages(prev => prev.map(m =>
              m.id === streamingMsgId
                ? { ...m, content: 'Rate limit reached briefly. Wait a few seconds and try again.', suggestedFollowUps: ['Retry'], isStreaming: false }
                : m
            ))
            return
          }
          // Fallback to non-streaming endpoint
          try {
            const response = await sendChatMessage(payload)
            let replyText = response?.reply || response?.content || ''
            let actions = response?.actions || []
            let followUps = response?.suggestedFollowUps || []

            if (typeof replyText === 'string' && replyText.trim().startsWith('{')) {
              try {
                const p = JSON.parse(replyText.trim())
                if (p.reply) { replyText = p.reply; actions = p.actions || actions; followUps = p.suggestedFollowUps || followUps }
              } catch {}
            }

            setMessages(prev => prev.map(m =>
              m.id === streamingMsgId
                ? { ...m, content: replyText || 'Here is what I found for you!', pendingActions: actions, suggestedFollowUps: followUps, isStreaming: false }
                : m
            ))
            speakText(replyText)
          } catch {
            setMessages(prev => prev.map(m =>
              m.id === streamingMsgId
                ? { ...m, content: '⚠️ I encountered an issue connecting to the AI engine. Please check your network or try again.', suggestedFollowUps: ['Retry', 'Check my tasks'], isStreaming: false }
                : m
            ))
          }
        }
      })
    } catch (err) {
      console.error('Chat request failed:', err)
      setMessages(prev => prev.map(m =>
        m.id === streamingMsgId
          ? { ...m, content: '⚠️ I encountered an issue connecting to the AI engine. Please check your network or try again.', suggestedFollowUps: ['Retry', 'Check my tasks'], isStreaming: false }
          : m
      ))
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null
      setLoading(false)
    }
  }

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort()
  }

  const handleCopyMessage = (id, text) => {
    if (!text) return
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedId(id)
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800)
  }

  const handleResetChat = () => {
    stopSpeaking()
    const freshMessages = [
      {
        id: 'welcome_reset',
        role: 'assistant',
        content: `Conversation cleared. Docked alongside **${pageMeta.label}** — what would you like to work on next?`,
        suggestedFollowUps: [],
        pendingActions: [],
        actionsExecuted: []
      }
    ]
    setMessages(freshMessages)
    const uid = getEffectiveUser()?.uid
    if (uid) {
      try { localStorage.removeItem(getLocalChatKey(uid)) } catch {}
    }
    v1Api.saveChatHistory(freshMessages).catch(() => {})
  }

  // Drag-resize handler (Antigravity-style edge resize handle)
  const startResize = (e) => {
    if (!onPanelWidthChange || !isDesktop) return
    e.preventDefault()
    const startX = e.touches ? e.touches[0].clientX : e.clientX
    const startWidth = panelWidth
    const maxAllowed = Math.max(420, Math.min(680, window.innerWidth - 620))

    onResizingChange?.(true)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'ew-resize'

    const handleMove = (ev) => {
      const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX
      const delta = dockSide === 'right' ? startX - clientX : clientX - startX
      const next = Math.round(Math.min(maxAllowed, Math.max(320, startWidth + delta)))
      onPanelWidthChange(next)
    }

    const handleEnd = () => {
      onResizingChange?.(false)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleEnd)
      window.removeEventListener('touchmove', handleMove)
      window.removeEventListener('touchend', handleEnd)
    }

    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleEnd)
    window.addEventListener('touchmove', handleMove)
    window.addEventListener('touchend', handleEnd)
  }

  const toggleWideMode = () => {
    if (!onPanelWidthChange) return
    const maxAllowed = typeof window !== 'undefined' ? Math.max(440, Math.min(540, window.innerWidth - 680)) : 520
    onPanelWidthChange(panelWidth >= 480 ? 400 : maxAllowed)
  }

  if (!isOpen) return null

  const isWide = panelWidth >= 480

  return (
    <>
      {/* Mobile / tablet backdrop only (desktop uses docked Chrome-Gemini side panel) */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="fixed inset-0 z-30 bg-black/40 backdrop-blur-xs lg:hidden"
        onClick={onClose}
      />

      {/* Docked Side Panel (movable Left/Right + edge drag-resizable on lg+) */}
      <motion.aside
        initial={{ x: dockSide === 'left' ? '-100%' : '100%' }}
        animate={{ x: 0 }}
        exit={{ x: dockSide === 'left' ? '-100%' : '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 320 }}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer.files?.[0]) handleImageFile(e.dataTransfer.files[0])
        }}
        style={
          isDesktop
            ? {
                width: `${panelWidth}px`,
                ...(dockSide === 'left'
                  ? { left: sidebarOffset, right: 'auto' }
                  : { right: 0, left: 'auto' }),
              }
            : undefined
        }
        className={`fixed top-0 bottom-0 z-40 w-full sm:w-[400px] bg-card shadow-2xl lg:shadow-none flex flex-col ${
          dockSide === 'left' && isDesktop
            ? 'border-r border-border'
            : 'right-0 border-l border-border'
        } ${dragOver ? 'ring-2 ring-orange-500 bg-orange-500/5' : ''}`}
        aria-label="LevelUP Gemini Side Panel"
        aria-labelledby="ai-chat-title"
      >
        {/* Drag-to-Resize Edge Handle (desktop only) */}
        {isDesktop && (
          <div
            onMouseDown={startResize}
            onTouchStart={startResize}
            onDoubleClick={() => onPanelWidthChange?.(400)}
            role="separator"
            aria-orientation="vertical"
            aria-label="Drag to resize AI chat width (double-click to reset)"
            title="Drag to resize chat width (double-click to reset to 400px)"
            className={`hidden lg:flex items-center justify-center group absolute top-0 bottom-0 w-2.5 z-50 cursor-ew-resize select-none ${
              dockSide === 'right' ? '-left-1' : '-right-1'
            }`}
          >
            <div
              className={`h-full w-[2px] transition-colors ${
                isResizing ? 'bg-orange-500' : 'bg-transparent group-hover:bg-orange-500/60'
              }`}
            />
            <div
              className={`absolute top-1/2 -translate-y-1/2 w-1.5 h-10 rounded-full transition-all ${
                isResizing
                  ? 'bg-orange-500 scale-y-110 opacity-100'
                  : 'bg-border opacity-0 group-hover:opacity-100 group-hover:bg-orange-500'
              }`}
            />
          </div>
        )}

        {/* Header */}
        <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-card shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white flex items-center justify-center shadow-2xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="ai-chat-title" className="text-sm font-bold text-foreground truncate">
                LevelUP Copilot
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                {includePageContext ? `${pageMeta.label} • ${vaultNotes.length} notes · ${tasks.length} tasks` : 'Private chat'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {/* Move Side Toggle (Left / Right) */}
            {isDesktop && onDockSideChange && (
              <button
                onClick={() => onDockSideChange(dockSide === 'right' ? 'left' : 'right')}
                title={dockSide === 'right' ? 'Move panel to Left side' : 'Move panel to Right side'}
                aria-label={dockSide === 'right' ? 'Move panel to Left side' : 'Move panel to Right side'}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                {dockSide === 'right' ? <PanelLeft className="w-4 h-4" /> : <PanelRight className="w-4 h-4" />}
              </button>
            )}

            {/* Wide / Compact Size Toggle */}
            {isDesktop && onPanelWidthChange && (
              <button
                onClick={toggleWideMode}
                title={isWide ? 'Compact chat width (400px)' : 'Expand chat width (~600px)'}
                aria-label={isWide ? 'Compact chat width' : 'Expand chat width'}
                className={`p-1.5 rounded-xl transition-colors ${
                  isWide
                    ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}

            {/* Voice Toggle */}
            <button
              onClick={() => {
                if (voiceEnabled) stopSpeaking()
                setVoiceEnabled(!voiceEnabled)
              }}
              title={voiceEnabled ? 'Voice Tutor: ON (Click to mute)' : 'Voice Tutor: OFF (Click to unmute)'}
              className={`p-1.5 rounded-xl transition-colors ${
                voiceEnabled
                  ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={handleResetChat}
              title="New conversation"
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={() => { stopSpeaking(); onClose() }}
              title="Close side panel (Ctrl + /)"
              aria-label="Close AI side panel"
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Context Toggle Bar */}
        <div className="px-4 py-1.5 border-b border-border/70 bg-secondary/30 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIncludePageContext(prev => !prev)}
            title={includePageContext ? 'Click to turn off workspace context sharing' : 'Click to share tasks, skills & Vault notes'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-all ${
              includePageContext
                ? 'bg-card text-foreground border-border shadow-2xs hover:border-orange-500/40'
                : 'bg-transparent text-muted-foreground border-border/60 hover:text-foreground'
            }`}
          >
            {includePageContext ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <Globe className="w-3 h-3 text-orange-500" />
                <span>Workspace Context: On</span>
              </>
            ) : (
              <>
                <EyeOff className="w-3 h-3" />
                <span>Workspace Context: Off</span>
              </>
            )}
          </button>

          <span className="text-[10px] text-muted-foreground hidden sm:inline">Ctrl + /</span>
        </div>

        {/* Live Speaking Indicator Banner */}
        {isSpeaking && (
          <div className="px-4 py-1.5 bg-orange-500/10 border-b border-orange-500/20 flex items-center justify-between text-xs text-orange-600 dark:text-orange-400">
            <span className="flex items-center gap-2 font-medium">
              <Volume2 className="w-3.5 h-3.5 animate-pulse" />
              <span>Speaking audio response...</span>
            </span>
            <button onClick={stopSpeaking} className="text-[10px] font-bold hover:underline">
              Stop
            </button>
          </div>
        )}

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-background/50">
          {messages.map((msg) => {
            const isUser = msg.role === 'user'
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div className={`max-w-[85%] space-y-2`}>
                  {/* User Image Attachment */}
                  {msg.image && (
                    <div className="rounded-2xl overflow-hidden border border-border max-w-[240px] shadow-xs">
                      <img src={msg.image} alt="Uploaded attachment" className="w-full h-auto object-cover max-h-[160px]" />
                    </div>
                  )}

                  {/* Bubble Content */}
                  <div
                    className={`group relative rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                      isUser
                        ? 'bg-orange-600 text-white font-medium rounded-tr-xs shadow-2xs'
                        : 'bg-card border border-border text-foreground shadow-2xs rounded-tl-xs'
                    }`}
                  >
                    {!isUser && !msg.isStreaming && msg.content && (
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.id, msg.content)}
                        title="Copy reply"
                        aria-label="Copy reply"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute top-2 right-2 p-1 rounded-lg bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground transition-opacity"
                      >
                        {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      </button>
                    )}
                    {isUser ? (
                      <div className="whitespace-pre-wrap font-sans">
                        {msg.content}
                      </div>
                    ) : (
                      <ChatMessageRenderer content={msg.content} />
                    )}
                  </div>

                  {/* ✋ HUMAN-IN-THE-LOOP PROPOSED ACTION CARD */}
                  {msg.pendingActions && msg.pendingActions.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-orange-500/5 border border-orange-500/20 space-y-2.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                          <ShieldCheck className="w-4 h-4 text-orange-500" />
                          <span>Proposed Workspace Changes ({msg.pendingActions.length})</span>
                        </div>
                        <span className="text-[10px] font-semibold text-orange-600 dark:text-orange-400">
                          Requires Approval
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {msg.pendingActions.map((act, i) => (
                          <div
                            key={i}
                            className="p-2 rounded-xl bg-card border border-border text-[11px] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-foreground truncate block">
                                {act.type === 'CREATE_TASK' ? `➕ Task: ${act.data?.title}` :
                                 act.type === 'CREATE_SKILL' ? `🌟 Skill: ${act.data?.title}` :
                                 act.type === 'UPDATE_SKILL_PROGRESS' ? `📈 Skill: ${act.data?.skillName} → ${act.data?.progress}%` :
                                 act.type === 'UPDATE_SKILL_SUBSKILLS' ? `✅ Subskills: ${act.data?.skillName}` :
                                 act.type === 'CREATE_GOAL' ? `🎯 Goal: ${act.data?.title}` :
                                 act.type === 'UPSERT_VAULT_NOTE' ? `📝 Vault Note: ${act.data?.filePath}` :
                                 act.type === 'UPDATE_TASK_STATUS' ? `🔄 Move: ${act.data?.taskTitle} → ${act.data?.status}` :
                                 act.type === 'UPDATE_TASK_PRIORITY' ? `⚡ Priority: ${act.data?.taskTitle} → ${act.data?.priority}` :
                                 act.type === 'UPDATE_ROADMAP_PHASE' ? `🧭 Roadmap Phase: ${act.data?.phaseTitle || `#${(act.data?.phaseIndex ?? 0) + 1}`} → ${act.data?.status}` :
                                 act.type === 'EXTRACT_NOTE_TASKS' ? `📋 Extract Tasks: ${act.data?.notePathOrTitle}` :
                                 act.type === 'LINK_RELATED_NOTES' ? `🔗 Auto-Link Note: ${act.data?.notePathOrTitle}` :
                                 act.type === 'UPDATE_TASK' ? `✏️ Update Task: ${act.data?.taskTitle}` :
                                 act.type === 'APPEND_VAULT_NOTE' ? `➕ Append Note: ${act.data?.notePathOrTitle}` :
                                 act.type === 'DELETE_VAULT_NOTE' ? `🗑️ Delete Note: ${act.data?.notePathOrTitle}` :
                                 act.type === 'DELETE_TASK' ? `🗑️ Delete Task: ${act.data?.taskTitle}` :
                                 act.data?.title || 'Proposed Change'}
                              </span>
                              {act.data?.priority && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {act.data.priority} Priority
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={() => executeApprovedActions(msg.id, msg.pendingActions)}
                          className="flex-1 py-1.5 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-2xs transition-all flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Approve & Save ({msg.pendingActions.length})</span>
                        </button>
                        <button
                          onClick={() => dismissPendingActions(msg.id)}
                          className="py-1.5 px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-muted-foreground font-semibold text-xs transition-all"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Actions Executed Banner */}
                  {msg.actionsExecuted && msg.actionsExecuted.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {msg.actionsExecuted.map((act, i) => {
                        const skipped = act.type === 'SKIPPED'
                        const dismissed = act.type === 'DISMISSED'
                        return (
                          <div
                            key={i}
                            className={`flex items-center gap-2 p-2.5 rounded-2xl text-[11px] border ${
                              dismissed
                                ? 'bg-secondary/60 border-border text-muted-foreground'
                                : skipped
                                  ? 'bg-amber-500/10 border-amber-500/20 text-amber-800 dark:text-amber-300'
                                  : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {dismissed ? (
                              <X className="w-4 h-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <CheckCircle2 className={`w-4 h-4 shrink-0 ${skipped ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                            )}
                            <div>
                              <div className={dismissed ? 'font-medium' : 'font-bold'}>{act.label}</div>
                              {act.details && <div className="text-[10px] opacity-80">{act.details}</div>}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {isUser && (
                  <div className="w-8 h-8 rounded-xl bg-secondary border border-border text-foreground flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            )
          })}

          {loading && !messages.some(m => m.isStreaming && m.content) && (
            <div className="flex gap-3 items-center">
              <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                <Sparkles className="w-4 h-4 animate-pulse" />
              </div>
              <div className="p-3 rounded-2xl bg-card border border-border flex items-center gap-2 text-xs text-muted-foreground">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-orange-600" />
                <span>Thinking & analyzing context...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Page-Aware Starter Prompts (initial state only) */}
        {messages.length === 1 && (
          <div className="px-4 py-2.5 border-t border-border bg-card/80">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
              Quick Starters for {pageMeta.label}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {pageMeta.prompts.map((item, i) => (
                <button
                  key={i}
                  onClick={() => handleSendMessage(item.prompt)}
                  className="p-2 rounded-xl text-left bg-secondary/50 border border-border hover:border-orange-500/50 hover:bg-orange-500/10 transition-all text-[11px] font-medium text-foreground line-clamp-2"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Image Attachment Preview */}
        {imageAttachment && (
          <div className="px-4 pt-2 pb-0 bg-card border-t border-border flex items-center gap-2">
            <div className="relative rounded-xl overflow-hidden border border-border w-14 h-14 shrink-0 shadow-2xs">
              <img src={imageAttachment} alt="Attachment" className="w-full h-full object-cover" />
              <button
                onClick={() => setImageAttachment(null)}
                className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/70 text-white hover:bg-black"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <span className="text-xs text-muted-foreground font-medium truncate">
              Architecture image attached • Ready to inspect
            </span>
          </div>
        )}

        {/* Input Footer */}
        <div className="p-4 border-t border-border bg-card shrink-0 space-y-2">
          {isRecording && (
            <div className="flex items-center justify-between p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs">
              <span className="flex items-center gap-2 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                Listening... Speak your prompt aloud
              </span>
              <button onClick={toggleRecording} className="text-[11px] font-bold underline">
                Done Speaking
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleSendMessage()
            }}
            className="flex items-center gap-2"
          >
            {/* Hidden file input for images */}
            <input
              ref={fileInputRef}
              id="ai-chat-file-input"
              name="attachment"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) handleImageFile(e.target.files[0])
              }}
            />

            {/* Attach Image / Architecture Diagram button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach architecture diagram or code screenshot"
              className="p-2.5 rounded-2xl bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            {/* Voice Microphone button */}
            <button
              type="button"
              onClick={toggleRecording}
              title={isRecording ? 'Stop recording' : 'Speak with Voice Tutor'}
              className={`p-2.5 rounded-2xl transition-all ${
                isRecording
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80'
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>

            <textarea
              ref={inputRef}
              id="ai-chat-prompt-input"
              name="prompt"
              rows={1}
              placeholder={isRecording ? 'Listening...' : `Ask Copilot about ${pageMeta.label}...`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSendMessage()
                }
              }}
              disabled={loading}
              className="flex-1 input-base py-2.5 px-3 text-xs font-medium rounded-2xl resize-none overflow-y-auto max-h-32 leading-relaxed"
            />

            {loading ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                title="Stop generating"
                aria-label="Stop generating"
                className="py-2.5 px-4 rounded-2xl shrink-0 inline-flex items-center justify-center gap-1.5 bg-secondary hover:bg-destructive/15 text-foreground hover:text-destructive border border-border font-bold transition-all"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !imageAttachment}
                className="py-2.5 px-4 rounded-2xl shrink-0 inline-flex items-center justify-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold transition-all shadow-xs disabled:opacity-40"
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}
          </form>
        </div>
      </motion.aside>
    </>
  )
}

export default AIChatDrawer
