import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { onAuthStateChanged, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from 'firebase/auth'
import { CheckCircle2, ShieldCheck } from 'lucide-react'
import { auth, DEV_BYPASS_USER, getEffectiveIdToken, isAuthBypassed } from '../firebase'
import { getApiBaseUrl } from '../services/httpClient'

export default function McpConsent() {
  const [params] = useSearchParams()
  const [user, setUser] = useState(isAuthBypassed ? DEV_BYPASS_USER : auth.currentUser)
  const [checking, setChecking] = useState(!isAuthBypassed)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const clientId = params.get('client_id') || ''
  const redirectUri = params.get('redirect_uri') || ''
  const codeChallenge = params.get('code_challenge') || ''
  const state = params.get('state') || ''
  const scope = params.get('scope') || 'mcp:tools'

  useEffect(() => {
    if (isAuthBypassed) return
    return onAuthStateChanged(auth, (u) => {
      setUser(u)
      setChecking(false)
    })
  }, [])

  const handleEmailLogin = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signInWithEmailAndPassword(auth, email, password)
    } catch (err) {
      setError(err?.message || 'Sign-in failed')
    } finally {
      setBusy(false)
    }
  }

  const handleGoogleLogin = async () => {
    setError('')
    setBusy(true)
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch (err) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/popup-blocked') {
        setError(
          'Google popup was closed or blocked inside this OAuth window. Sign in with Email/Password below, or click "Open Login Tab" and then "Refresh Session".'
        )
      } else {
        setError(err?.message || 'Google sign-in failed')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleApprove = async () => {
    if (!clientId || !redirectUri || !codeChallenge) {
      setError('Missing OAuth PKCE parameters in URL.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const idToken = await getEffectiveIdToken(true)
      const form = document.createElement('form')
      form.method = 'POST'
      form.action = `${getApiBaseUrl()}/mcp/oauth/authorize/approve`
      const fields = {
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        state,
        scope,
        ...(idToken ? { id_token: idToken } : {}),
      }
      Object.entries(fields).forEach(([k, v]) => {
        const input = document.createElement('input')
        input.type = 'hidden'
        input.name = k
        input.value = String(v ?? '')
        form.appendChild(input)
      })
      document.body.appendChild(form)
      form.submit()
    } catch (err) {
      setError(err?.message || 'Authorization failed')
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-lg space-y-5">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-orange-500">
            LevelUP Cloud Vault MCP
          </span>
          <h1 className="text-xl font-bold text-foreground mt-1 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-orange-500" />
            Connect External AI Client
          </h1>
          <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
            Grant read &amp; write access to your Vault notes, study tasks, and Knowledge Graph (<code className="text-foreground">{scope}</code>).
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
            {error}
          </div>
        )}

        {checking ? (
          <p className="text-xs text-muted-foreground">Checking LevelUP session...</p>
        ) : !user ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={busy}
              className="w-full h-10 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
            >
              Continue with Google
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.open('/login', '_blank', 'noopener,noreferrer')}
                className="h-9 rounded-xl border border-border bg-background hover:bg-secondary text-[11px] font-medium text-foreground transition-colors"
              >
                Open Login Tab
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-9 rounded-xl border border-border bg-background hover:bg-secondary text-[11px] font-medium text-foreground transition-colors"
              >
                Refresh Session
              </button>
            </div>
            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-border" />
              <span className="mx-3 text-[10px] uppercase text-muted-foreground">or email</span>
              <div className="flex-grow border-t border-border" />
            </div>
            <form onSubmit={handleEmailLogin} className="space-y-2.5">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground outline-none focus:border-orange-500/60"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground outline-none focus:border-orange-500/60"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors"
              >
                {busy ? 'Signing in...' : 'Sign In to LevelUP'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/30 p-3 text-xs space-y-1">
              <div className="text-muted-foreground">Signed in as</div>
              <div className="font-semibold text-foreground">{user.email || user.uid}</div>
              {clientId && (
                <div className="text-[11px] text-muted-foreground pt-1">
                  Client ID: <code className="text-foreground">{clientId}</code>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleApprove}
              disabled={busy}
              className="w-full h-11 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy ? 'Connecting...' : 'Approve & Connect'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
