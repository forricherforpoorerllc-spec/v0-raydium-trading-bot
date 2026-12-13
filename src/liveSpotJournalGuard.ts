import * as fs from 'fs'
import * as path from 'path'

/**
 * Bind all verified swap / platform-fee / custody / Jito journals to a stable
 * absolute path. A path alone does not prove a Render persistent volume;
 * deployment acceptance MUST separately verify the underlying mount.
 */
const JOURNAL_SUBDIRS = {
  JUPITER_SPOT_PERSISTENT_JOURNAL_DIR: '.authorized-spot-journal',
  SPOT_TRADE_FEE_JOURNAL_DIR: '.spot-trade-fees',
  LAP_TRADE_FEE_JOURNAL_DIR: '.lap-trade-fees',
  CUSTODY_JOURNAL_DIR: '.custody-journal',
  TRADE_JOURNAL_DIR: '.trade-journal',
} as const

function checkPath(dir: string): void {
  if (!path.isAbsolute(dir) || dir.startsWith('/tmp/') || dir === '/tmp' ||
      dir.startsWith('/var/tmp/') || dir === '/var/tmp' ||
      dir.split(path.sep).includes('..')) {
    throw Error('UNIFIED_SPOT_PERSISTENT_SESSION_DIR_REQUIRED')
  }
}

export function configureLiveSpotJournals(sessionDir: string): Record<string, string> {
  checkPath(sessionDir)
  const configured: Record<string, string> = {}
  for (const [key, subdir] of Object.entries(JOURNAL_SUBDIRS)) {
    const target = process.env[key] || path.join(sessionDir, subdir)
    checkPath(target)
    process.env[key] = target
    configured[key] = target
  }
  return configured
}

/**
 * Run BEFORE a funded session begins, including before the original Jito
 * bundled BUY phase. Failure to fsync any journal is an explicit pre-trade
 * failure, never an excuse to try a non-journaled router.
 */
export function verifyWritableLiveSpotJournals(sessionDir: string): void {
  const dirs = configureLiveSpotJournals(sessionDir)
  // A writable container directory alone is NOT durable storage. The
  // configured fee, trading and custody journals must all live on the same
  // actual attached production disk, not a silently ephemeral override.
  if(process.env.NODE_ENV==='production'){
    const mount=process.env.PERSISTENT_DATA_MOUNT
    if(!mount||!path.isAbsolute(mount))
      throw Error('UNIFIED_SPOT_PERSISTENT_MOUNT_NOT_CONFIGURED')
    let root:string
    try{
      root=fs.realpathSync(mount)
      if(root==='/'||root==='/tmp')
        throw Error('UNIFIED_SPOT_PERSISTENT_MOUNT_INVALID')
      const mounted=fs.readFileSync('/proc/self/mountinfo','utf8').split('\n')
        .some(line=>line.split(' ')[4]===root)
      if(!mounted)throw Error('UNIFIED_SPOT_PERSISTENT_MOUNT_NOT_ATTACHED')
      for(const dir of Object.values(dirs)){
        fs.mkdirSync(dir,{recursive:true,mode:0o700})
        if(!fs.realpathSync(dir).startsWith(root+path.sep))
          throw Error('UNIFIED_SPOT_JOURNAL_OUTSIDE_PERSISTENT_MOUNT')
      }
    }catch(error){
      if((error as Error)?.message?.startsWith('UNIFIED_SPOT_'))throw error
      throw Error('UNIFIED_SPOT_PERSISTENT_MOUNT_UNVERIFIABLE')
    }
  }
  for (const [key, dir] of Object.entries(dirs)) {
    let file: string | null = null
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      if (!fs.statSync(dir).isDirectory()) throw Error('NOT_A_DIRECTORY')
      file = path.join(dir, '.startup-probe-' + process.pid + '-' + process.hrtime.bigint().toString(16))
      const fd = fs.openSync(file, 'wx', 0o600)
      try {
        fs.writeSync(fd, 'JOURNAL_WRITABLE')
        fs.fsyncSync(fd)
      } finally { fs.closeSync(fd) }
      fs.unlinkSync(file)
      file = null
      const dirfd = fs.openSync(dir, 'r')
      try { fs.fsyncSync(dirfd) } finally { fs.closeSync(dirfd) }
    } catch {
      // Failure must occur before opening the Jito buy phase.
      throw Error('UNIFIED_SPOT_DURABLE_JOURNAL_UNAVAILABLE_' + key)
    } finally {
      if (file) { try { fs.unlinkSync(file) } catch { /* best effort */ } }
    }
  }
}
