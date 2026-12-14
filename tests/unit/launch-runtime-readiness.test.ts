import {liveLaunchPersistenceIssue,liveAmmV4ReleaseIssue} from '../../lib/launch-runtime'

describe('Live launch cannot use ephemeral recovery storage',()=>{
 const key='9'.repeat(64)
 test('production with only PORT refuses to sign any transaction',()=>{
  expect(liveLaunchPersistenceIssue({NODE_ENV:'production',PORT:'10000'} as any))
   .toMatch(/SESSION_DIR and RECOVERY_DIR/)
 })
 test('temporary or repository-relative paths are not persistent custody backups',()=>{
  expect(liveLaunchPersistenceIssue({
   NODE_ENV:'production',SESSION_DIR:'/tmp/bot-sessions',RECOVERY_DIR:'/data/recovery',
   SESSION_ENCRYPTION_KEY:key,
  } as any)).toMatch(/attached persistent disk/)
  expect(liveLaunchPersistenceIssue({
   NODE_ENV:'production',SESSION_DIR:'sessions',RECOVERY_DIR:'/data/recovery',
   SESSION_ENCRYPTION_KEY:key,
  } as any)).toMatch(/SESSION_DIR/)
 })
 test('configured absolute paths and encryption key meet code-level preflight',()=>{
  expect(liveLaunchPersistenceIssue({
   NODE_ENV:'production',SESSION_DIR:'/data/sessions',RECOVERY_DIR:'/data/recovery',
   SESSION_ENCRYPTION_KEY:key,
  } as any)).toBeNull()
 })
 test('production must not run without its encrypted wallet backup key',()=>{
  expect(liveLaunchPersistenceIssue({
   NODE_ENV:'production',SESSION_DIR:'/data/sessions',RECOVERY_DIR:'/data/recovery',
  } as any)).toMatch(/SESSION_ENCRYPTION_KEY/)
 })
 test('test mode and dry run remain no-send and need no production disk',()=>{
  expect(liveLaunchPersistenceIssue({NODE_ENV:'test'} as any)).toBeNull()
  expect(liveLaunchPersistenceIssue({NODE_ENV:'production',DRY_RUN:'true'} as any)).toBeNull()
 })
})

describe('Independent AMM v4 live release gate',()=>{
 test.each([undefined,'false','TRUE','1',''])('production rejects absent or invalid opt-in %s',(value)=>{
  expect(liveAmmV4ReleaseIssue({NODE_ENV:'production',AMM_V4_LIVE_ENABLED:value})).toMatch(/not enabled/)
 })
 test('production requires explicit true and test mode preserves validator acceptance',()=>{
  expect(liveAmmV4ReleaseIssue({NODE_ENV:'production',AMM_V4_LIVE_ENABLED:'true'})).toBeNull()
  expect(liveAmmV4ReleaseIssue({NODE_ENV:'test'})).toBeNull()
 })
})
