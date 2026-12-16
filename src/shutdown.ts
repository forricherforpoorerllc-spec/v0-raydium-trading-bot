/**
 * Cooperative process shutdown.
 *
 * A signal requests cancellation; it does NOT establish that outstanding
 * trading/custody tasks have settled, or authorize a successful process exit.
 * The lifecycle owner calls finishGracefulShutdown only AFTER awaiting its
 * active tasks, including wallet recovery and receipt reconciliation.
 */
import chalk from 'chalk';
import { createLogger } from './logger';
import { alertShutdown } from './alerts';

const log = createLogger('shutdown');
type ShutdownCallback = () => Promise<void>;

let shutdownRequested = false;
let shutdownCallbacks: ShutdownCallback[] = [];
let handlersInstalled = false;
let finalizePromise: Promise<void> | null = null;

export function isShutdownRequested(): boolean {
  return shutdownRequested;
}
export function requestShutdown(): void {
  shutdownRequested = true;
}

/** Callbacks execute only after the caller has settled custody work. */
export function onShutdown(cb: ShutdownCallback): void {
  if (finalizePromise) throw new Error('SHUTDOWN_FINALIZATION_ALREADY_STARTED');
  shutdownCallbacks.push(cb);
}

/**
 * Await after active work drains. No timeout or Promise.race may allow this
 * method to claim completion while a callback is still running.
 */
export async function finishGracefulShutdown(): Promise<void> {
  if (!shutdownRequested) return;
  if (!finalizePromise) {
    finalizePromise = (async () => {
      for (const callback of shutdownCallbacks) {
        await callback(); // A failed callback is NOT successful shutdown.
      }
      log.info('Shutdown callbacks settled; lifecycle owner may now exit.');
    })();
  }
  await finalizePromise;
}

/**
 * Install once. SIGTERM, SIGINT, and repeated signals only request stop.
 * Forced SIGKILL or host-level eviction cannot be caught; restart must
 * reconcile durable session, custody, and trade journals.
 *
 * Injectable event source permits isolated signal tests without touching
 * the Jest runner's real process signal handlers.
 */
export function installShutdownHandlers(source: Pick<NodeJS.Process, 'on'> = process): void {
  if (handlersInstalled) return;
  handlersInstalled = true;
  const handle = (signal: 'SIGTERM' | 'SIGINT') => {
    if (shutdownRequested) {
      log.warn('Shutdown already requested; still waiting for lifecycle settlement.');
      return;
    }
    requestShutdown();
    console.log(chalk.yellow('Received ' + signal +
      ': stopping new work; waiting for outstanding transfers and wallet recovery.'));
    log.info('Cooperative shutdown requested (' + signal + ')');
    alertShutdown('Received ' + signal).catch(() => {});
    // Intentionally NO process.exit(), forced timeout, or early callback.
  };
  source.on('SIGTERM', () => handle('SIGTERM'));
  source.on('SIGINT', () => handle('SIGINT'));
}
