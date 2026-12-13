/** Confirm that money-bearing session state is on an attached persistent
 * filesystem, not the writable but ephemeral Render container layer.
 * Successful fsync alone does NOT demonstrate restart persistence.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

export function assertRecoveryPersistentMount(env: NodeJS.ProcessEnv=process.env):void {
  if(env.NODE_ENV==='test')return // Unit tests use isolated temporary dirs.
  const mount=env.PERSISTENT_DATA_MOUNT
  const sessionDir=env.SESSION_DIR
  const recoveryDir=env.RECOVERY_DIR
  if(!mount || !sessionDir || !recoveryDir ||
     !path.isAbsolute(mount) || !path.isAbsolute(sessionDir) || !path.isAbsolute(recoveryDir))
    throw Error('RECOVERY_PERSISTENT_STORAGE_NOT_CONFIGURED')
  let realMount:string
  try{realMount=fs.realpathSync(mount)}
  catch{throw Error('RECOVERY_PERSISTENT_MOUNT_NOT_FOUND')}
  if(realMount==='/' || realMount==='/tmp'||realMount.startsWith('/tmp/'))
    throw Error('RECOVERY_UNSAFE_STORAGE_MOUNT')
  const inside=(dir:string)=>{
    const actual=fs.realpathSync(dir)
    return actual.startsWith(realMount+path.sep)
  }
  try{
    if(!inside(sessionDir)||!inside(recoveryDir))
      throw Error('RECOVERY_DIRS_NOT_ON_PERSISTENT_MOUNT')
    const mounts=fs.readFileSync('/proc/self/mountinfo','utf8')
    const distinct=mounts.split('\n').some(line=>line.split(' ')[4]===realMount)
    if(!distinct)throw Error('RECOVERY_PERSISTENT_MOUNT_NOT_ATTACHED')
  }catch(error){
    if(error instanceof Error && error.message.startsWith('RECOVERY_'))throw error
    throw Error('RECOVERY_PERSISTENT_STORAGE_UNVERIFIED')
  }
}
