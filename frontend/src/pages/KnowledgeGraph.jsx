import React, { Suspense, lazy } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/layout/AppShell'

const KnowledgeGraphPanel = lazy(() => import('../components/vault/KnowledgeGraphPanel'))

const KnowledgeGraph = () => {
  const navigate = useNavigate()

  return (
    <AppShell fullBleed>
      <div className="flex-1 min-h-0 flex flex-col w-full h-[calc(100vh-var(--topbar-h))] animate-fade-in">
        <Suspense
          fallback={
            <div className="flex-1 m-4 skeleton rounded-2xl" />
          }
        >
          <KnowledgeGraphPanel onOpenSkill={(skillId) => navigate(`/skills/${skillId}`)} />
        </Suspense>
      </div>
    </AppShell>
  )
}

export default KnowledgeGraph
