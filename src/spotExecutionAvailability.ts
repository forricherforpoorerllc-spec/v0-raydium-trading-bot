/** Spot execution readiness is based on actual security prerequisites, not
 * a redundant opt-in flag or a paid provider credential.
 * Jupiter V2 supports keyless 0.5 RPS requests; the wallet alone signs.
 * An explicit JUPITER_SPOT_EXECUTION_ENABLED=false remains an operator kill switch.
 */
import * as path from 'path';
import {createHmac} from 'crypto';

function safeSecret(value:unknown):value is string{
  return typeof value==='string' && value.length>=32 &&
    !/^(.)\\1+$/.test(value);
}

/** Derive a domain-separated spot HMAC key from the already provisioned
 * long-lived session key if no dedicated spot secret is present.
 * Explicitly configured weak spot secrets fail closed instead of falling back.
 */
export function resolveStandaloneSpotPermitKey(env:NodeJS.ProcessEnv=process.env):string|null{
  const dedicated=env.JUPITER_SPOT_PERMIT_SECRET;
  if(dedicated!==undefined && dedicated!=='')
    return safeSecret(dedicated)?dedicated:null;
  const session=env.SESSION_AUTH_SECRET;
  if(!safeSecret(session))return null;
  return createHmac('sha256',session)
    .update('solana-launch-tools:standalone-spot-permit:key-derivation:v1')
    .digest('hex');
}

export function isStandaloneSpotConfigured(env:NodeJS.ProcessEnv=process.env):boolean{
  const flag=env.JUPITER_SPOT_EXECUTION_ENABLED;
  const folder=env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
  const rpc=env.RPC_URL;
  return (flag===undefined||flag===''||flag==='true') &&
    resolveStandaloneSpotPermitKey(env)!==null &&
    typeof rpc==='string' && rpc.startsWith('https://') &&
    typeof folder==='string' && path.isAbsolute(folder) &&
    !folder.startsWith('/tmp') && !folder.startsWith('/var/tmp') &&
    !folder.includes('..');
}
