import { execSync } from 'child_process'
import { existsSync } from 'fs'

/**
 * Playwright global setup — runs once before all projects.
 * Ensures Chromium system libraries are installed (libatk etc).
 * The install is done via `npm run test:system` pre-step; this just
 * verifies and warns if still missing after that step.
 */
export default async function globalSetup() {
  const playwrightCacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH
    || `${process.env.HOME}/.cache/ms-playwright`

  let bin: string | undefined
  try {
    const result = execSync(
      `find "${playwrightCacheDir}" -name 'chrome-headless-shell' -type f 2>/dev/null | head -1`,
      { encoding: 'utf-8', timeout: 5000 }
    ).trim()
    if (result) bin = result
  } catch { /* ignore */ }

  if (!bin || !existsSync(bin)) return

  let missingLibs = false
  try {
    const lddOut = execSync(`ldd "${bin}" 2>&1`, { encoding: 'utf-8', timeout: 5000 })
    missingLibs = lddOut.includes('not found')
  } catch {
    missingLibs = true
  }

  if (missingLibs) {
    console.warn('[globalSetup] WARNING: Chromium still has missing system libraries.')
    console.warn('[globalSetup] Run: sudo npx playwright install-deps chromium')
  }
}
