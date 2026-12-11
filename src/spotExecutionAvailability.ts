/** Read-only deployment readiness for the external-wallet Jupiter spot UI.
 * Mirrors the existing permit and persistent journal guards without touching
 * any credentials, network, signing state or filesystem.
 */
import * as path from 'path';

export function isStandaloneSpotConfigured(env:NodeJS.ProcessEnv=process.env):boolean {
  const apiKey=env.JUPITER_API_KEY;
  const secret=env.JUPITER_SPOT_PERMIT_SECRET;
  const folder=env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
  const rpc=env.RPC_URL;
  return env.JUPITER_SPOT_EXECUTION_ENABLED==='true' &&
    typeof apiKey==='string' && apiKey.length>=8 &&
    typeof secret==='string' && secret.length>=32 && !/^(.)\1+$/.test(secret) &&
    typeof rpc==='string' && rpc.startsWith('https://') &&
    typeof folder==='string' && path.isAbsolute(folder) &&
    !folder.startsWith('/tmp') && !folder.startsWith('/var/tmp') &&
    !folder.includes('..');
}
