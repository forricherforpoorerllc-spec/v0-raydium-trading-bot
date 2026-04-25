"use client"

import { useEffect, useState } from "react"
import { Key, Copy, Check, X, LifeBuoy } from "lucide-react"

const SEEN_KEY = "rv:recovery-seen"

/**
 * Shows a one-time modal on the user's first dashboard visit prompting them
 * to copy their recovery code (the uid cookie value). The cookie is httpOnly
 * so we fetch it from /api/recover. Without this code, clearing browser
 * cookies = permanent loss of all sessions and wallet keys for that browser.
 */
export default function RecoveryBanner() {
  const [open, setOpen] = useState(false)
  const [uid, setUid] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreVal, setRestoreVal] = useState("")
  const [restoreErr, setRestoreErr] = useState<string | null>(null)
  const [restoreOk, setRestoreOk] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    if (localStorage.getItem(SEEN_KEY)) return
    let cancelled = false
    fetch("/api/recover").then(r => r.json()).then(data => {
      if (cancelled) return
      if (data?.ok && data.uid) {
        setUid(data.uid)
        setOpen(true)
      } else {
        // No identity — silently mark seen so we don't loop
        localStorage.setItem(SEEN_KEY, "1")
      }
    }).catch(() => { /* offline, try next visit */ })
    return () => { cancelled = true }
  }, [])

  function dismiss() {
    localStorage.setItem(SEEN_KEY, "1")
    setOpen(false)
  }

  async function copy() {
    if (!uid) return
    try {
      await navigator.clipboard.writeText(uid)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard blocked */ }
  }

  async function doRestore() {
    setRestoreErr(null)
    const code = restoreVal.trim().toLowerCase()
    if (!/^[0-9a-f]{32}$/.test(code)) {
      setRestoreErr("Code must be 32 hex characters.")
      return
    }
    try {
      const res = await fetch("/api/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: code }),
      })
      const data = await res.json()
      if (data?.ok) {
        setRestoreOk(true)
        localStorage.setItem(SEEN_KEY, "1")
        setTimeout(() => window.location.reload(), 1200)
      } else {
        setRestoreErr(data?.error || "Restore failed")
      }
    } catch (e: any) {
      setRestoreErr(e?.message || "Network error")
    }
  }

  // Floating "Restore account" button is always available in the corner.
  return (
    <>
      {!open && !restoreOpen && (
        <button
          onClick={() => setRestoreOpen(true)}
          className="fixed bottom-20 right-4 md:bottom-4 md:right-4 z-30 px-3 py-2 rounded-full bg-card border border-border text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 shadow-lg flex items-center gap-1.5"
          title="Restore your account using a recovery code"
        >
          <LifeBuoy className="w-3.5 h-3.5" />
          Restore
        </button>
      )}

      {open && uid && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-2">
                <Key className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-semibold">Save your recovery code</h2>
              </div>
              <button onClick={dismiss} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-muted-foreground mb-4">
              This code is the only way to access your sessions and wallet keys. If you clear cookies or switch browsers without it, your funds are unrecoverable.
            </p>

            <div className="bg-secondary/40 border border-border rounded-md p-3 font-mono text-xs break-all mb-3">
              {uid}
            </div>

            <button
              onClick={copy}
              className="w-full mb-3 px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2 hover:opacity-90"
            >
              {copied ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy code</>}
            </button>

            <button
              onClick={dismiss}
              className="w-full text-xs text-muted-foreground hover:text-foreground"
            >
              I&apos;ve saved it — don&apos;t show again
            </button>
          </div>
        </div>
      )}

      {restoreOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-2">
                <LifeBuoy className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-semibold">Restore account</h2>
              </div>
              <button
                onClick={() => { setRestoreOpen(false); setRestoreErr(null); setRestoreOk(false); setRestoreVal("") }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-muted-foreground mb-4">
              Paste the 32-character recovery code you saved earlier. This will replace your current identity — make sure you&apos;ve saved the current one first if you have active sessions.
            </p>

            <input
              type="text"
              value={restoreVal}
              onChange={(e) => setRestoreVal(e.target.value)}
              placeholder="0123456789abcdef..."
              className="w-full mb-3 px-3 py-2 rounded-md bg-secondary/40 border border-border font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />

            {restoreErr && (
              <p className="text-xs text-destructive mb-3">{restoreErr}</p>
            )}
            {restoreOk && (
              <p className="text-xs text-buy mb-3">Restored — reloading...</p>
            )}

            <button
              onClick={doRestore}
              disabled={restoreOk}
              className="w-full px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              Restore
            </button>
          </div>
        </div>
      )}
    </>
  )
}
