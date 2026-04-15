import chalk from 'chalk';
import { createLogger } from './logger';
import { closeLogStream } from './logger';
import { alertShutdown } from './alerts';

const log = createLogger('shutdown');

type ShutdownCallback = () => Promise<void>;

let shutdownRequested = false;
let shutdownCallbacks: ShutdownCallback[] = [];
let isShuttingDown = false;

/**
 * Returns true if a graceful shutdown has been requested (SIGTERM/SIGINT).
 * Trading loops should check this periodically and wind down cleanly.
 */
export function isShutdownRequested(): boolean {
  return shutdownRequested;
}

/**
 * Register a callback to run during graceful shutdown.
 * Callbacks run in registration order. Each gets up to 15 seconds.
 */
export function onShutdown(cb: ShutdownCallback): void {
  shutdownCallbacks.push(cb);
}

/**
 * Programmatically request a graceful shutdown (e.g. from sessionRunner).
 */
export function requestShutdown(): void {
  shutdownRequested = true;
}

/**
 * Install SIGTERM/SIGINT handlers. Call once at startup.
 * On first signal: sets shutdownRequested=true and runs all registered callbacks.
 * On second signal: forces immediate exit.
 */
export function installShutdownHandlers(): void {
  const handler = async (signal: string) => {
    if (isShuttingDown) {
      // Second signal — force exit
      console.log(chalk.red('\nForced exit.'));
      process.exit(1);
    }

    isShuttingDown = true;
    shutdownRequested = true;

    console.log(chalk.bold.yellow(`\n  ╔══ GRACEFUL SHUTDOWN (${signal}) ══════════════════════╗`));
    console.log(chalk.yellow('  ║  Finishing current round, collecting funds...     ║'));
    console.log(chalk.yellow('  ║  Press Ctrl+C again to force exit.                ║'));
    console.log(chalk.bold.yellow('  ╚═══════════════════════════════════════════════════╝\n'));

    log.info(`Graceful shutdown requested (${signal})`);

    // Fire alert (best-effort)
    alertShutdown(`Received ${signal}`).catch(() => {});

    // Run shutdown callbacks with per-callback timeout
    for (const cb of shutdownCallbacks) {
      try {
        await Promise.race([
          cb(),
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('Shutdown callback timeout')), 15_000)
          ),
        ]);
      } catch (err: any) {
        log.error(`Shutdown callback failed: ${err.message}`);
      }
    }

    closeLogStream();
    log.info('Shutdown complete.');
    process.exit(0);
  };

  process.on('SIGTERM', () => handler('SIGTERM'));
  process.on('SIGINT', () => handler('SIGINT'));
}
