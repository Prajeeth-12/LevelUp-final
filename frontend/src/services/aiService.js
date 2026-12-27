import axios from 'axios'
import { getApiBaseUrl, getAuthHeaders } from './httpClient'

const client = axios.create({
  baseURL: getApiBaseUrl(),
})

const withAuth = async () => ({ headers: await getAuthHeaders() })

const post = async (path, payload) => {
  const config = await withAuth()
  const { data } = await client.post(path, payload, config)
  return data
}

export const generateSubskills = (payload) => post('/api/ai/generate-subskills', payload)
export const timeEstimate = (payload) => post('/api/ai/time-estimate', payload)
export const runOnboarding = (payload) => post('/api/ai/onboard', payload)
export const sendChatMessage = (payload) => post('/api/ai/chat', payload)
export const autoOrganizeTasks = (payload) => post('/api/ai/auto-organize-tasks', payload)

export const streamChatMessage = async (payload, { signal, onToken, onToolCall, onDone, onError }) => {
  const baseUrl = getApiBaseUrl()
  const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) }

  try {
    const res = await fetch(`${baseUrl}/api/ai/chat/stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    })

    if (!res.ok) throw new Error(`HTTP ${res.status}`)

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let sawDone = false

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event = JSON.parse(line.slice(6))
          if (event.type === 'token' && onToken) onToken(event.content)
          else if (event.type === 'tool_call' && onToolCall) onToolCall(event.action)
          else if (event.type === 'done') {
            sawDone = true
            if (onDone) onDone(event)
          }
        } catch {}
      }
    }

    if (!sawDone && onDone) onDone({ actions: [], suggestedFollowUps: [] })
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (onDone) onDone({ aborted: true, actions: [], suggestedFollowUps: [] })
      return
    }
    if (onError) onError(err)
  }
}
