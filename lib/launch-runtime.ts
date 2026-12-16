/** Fail closed before any live launch signature when durable recovery cannot
 * be configured. Environment checks cannot prove that an external disk is
 * mounted: the hosting service must mount persistent storage separately.
 */
import path from 'path'
import os from 'os'

function usablePersistentPath(value:string|undefined):boolean {
 if(!value||!path.isAbsolute(value))return false
 const resolved=path.resolve(value)
 const cwd=path.resolve(process.cwd())
 const tmp=path.resolve(os.tmpdir())
 return resolved!==cwd&&!resolved.startsWith(cwd+path.sep)&&
  resolved!==tmp&&!resolved.startsWith(tmp+path.sep)
}

/** Returns a user-safe readiness error or null. No wallet/private data read. */
export function liveLaunchPersistenceIssue(
 env:NodeJS.ProcessEnv=process.env,
):string|null {
 if(env.NODE_ENV!=='production'||env.DRY_RUN==='true')return null
 if(!usablePersistentPath(env.SESSION_DIR)||
    !usablePersistentPath(env.RECOVERY_DIR))
  return 'Live launches require absolute, non-temporary SESSION_DIR and RECOVERY_DIR on an attached persistent disk.'
 if(!/^[0-9a-fA-F]{64}$/.test(env.SESSION_ENCRYPTION_KEY||''))
  return 'Live launches require a configured SESSION_ENCRYPTION_KEY for encrypted wallet recovery.'
 return null
}
