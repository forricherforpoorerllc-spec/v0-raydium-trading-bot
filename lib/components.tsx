"use client"

/**
 * Lightweight toast helper — renders a temporary notification.
 * Falls back to console when DOM is unavailable (SSR / tests).
 */
export function toast(message: string, variant: "success" | "error" | "info" = "info") {
  if (typeof document === "undefined") {
    console.log(`[toast:${variant}] ${message}`)
    return
  }

  const existing = document.getElementById("__app_toast")
  if (existing) existing.remove()

  const el = document.createElement("div")
  el.id = "__app_toast"
  el.setAttribute("role", "status")
  el.setAttribute("aria-live", "polite")

  const bg =
    variant === "success"
      ? "rgba(34,197,94,0.95)"
      : variant === "error"
        ? "rgba(239,68,68,0.95)"
        : "rgba(59,130,246,0.95)"

  Object.assign(el.style, {
    position: "fixed",
    bottom: "24px",
    right: "24px",
    zIndex: "9999",
    padding: "10px 18px",
    borderRadius: "8px",
    background: bg,
    color: "#fff",
    fontSize: "13px",
    fontWeight: "600",
    boxShadow: "0 4px 24px rgba(0,0,0,0.3)",
    opacity: "0",
    transform: "translateY(8px)",
    transition: "opacity 0.2s, transform 0.2s",
    pointerEvents: "none",
  } as CSSStyleDeclaration)

  el.textContent = message
  document.body.appendChild(el)

  requestAnimationFrame(() => {
    el.style.opacity = "1"
    el.style.transform = "translateY(0)"
  })

  setTimeout(() => {
    el.style.opacity = "0"
    el.style.transform = "translateY(8px)"
    setTimeout(() => el.remove(), 250)
  }, 3000)
}
