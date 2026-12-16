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
export default function RecoveryBanner({ restoreRequest = 0 }: { restoreRequest?: number }) {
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

  useEffect(() => {
    if (restoreRequest > 0) { setOpen(false); setRestoreOpen(true) }
  }, [restoreRequest])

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
      setRestoreErr("Enter your complete 32-character recovery code.")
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

  return (
    <>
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
              Save this code somewhere private. You need it to restore access to your previous sessions and associated wallets if you switch browsers or clear cookies. It does not extend the temporary wallet recovery window.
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
            <button type="button" onClick={() => { setOpen(false); setRestoreOpen(true) }} className="w-full mt-3 text-sm text-primary hover:underline">Already have a recovery code? Restore access</button>
          </div>
        </div>
      )}

      {restoreOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-2">
                <LifeBuoy className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-semibold">Restore Your Access</h2>
              </div>
              <button
                onClick={() => { setRestoreOpen(false); setRestoreErr(null); setRestoreOk(false); setRestoreVal(""); if (uid && !localStorage.getItem(SEEN_KEY)) setOpen(true) }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-muted-foreground mb-4">
              Enter your saved 32-character recovery code to regain access to previous sessions and associated wallets. Use a fresh browser profile if you already have an identity in this browser. Restoring access does not move funds or extend temporary wallet expiry.
            </p>

            <input
              type="text"
              value={restoreVal}
              onChange={(e) => setRestoreVal(e.target.value)}
              aria-label="Recovery code"
              placeholder="Enter your 32-character recovery code"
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
              Restore Access
            </button>
          </div>
        </div>
      )}
    </>
  )
}
