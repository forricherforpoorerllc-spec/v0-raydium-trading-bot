/** Offline-only cooperative shutdown tests — no chain access. */
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';

jest.mock('../../src/logger', () => ({
  createLogger: () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn(),
  }),
}));
jest.mock('../../src/alerts', () => ({
  alertShutdown: jest.fn().mockResolvedValue(undefined),
}));
type Module = typeof import('../../src/shutdown');
function isolatedController(): Module {
  let mod!: Module;
  jest.isolateModules(() => { mod = require('../../src/shutdown') as Module; });
  return mod;
}

describe('cooperative SIGINT/SIGTERM shutdown never exits active custody', () => {
  test('SIGTERM and repeat do not exit or run cleanup until caller completes recovery', async () => {
    const c = isolatedController();
    const emitter = new EventEmitter();
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('PROCESS_EXIT_BEFORE_CUSTODY_SETTLEMENT');
    });
    let release!: () => void;
    const recovery = new Promise<void>(resolve => { release = resolve; });
    let callbackStarted = 0;
    let callbackCompleted = 0;
    c.onShutdown(async () => {
      callbackStarted++;
      await recovery;
      callbackCompleted++;
    });
    try {
      c.installShutdownHandlers(emitter);
      c.installShutdownHandlers(emitter);
      expect(emitter.listenerCount('SIGTERM')).toBe(1);
      emitter.emit('SIGTERM');
      emitter.emit('SIGTERM');
      expect(c.isShutdownRequested()).toBe(true);
      expect(callbackStarted).toBe(0);
      expect(exitSpy).not.toHaveBeenCalled();
      const finalized = c.finishGracefulShutdown();
      await Promise.resolve();
      expect(callbackStarted).toBe(1);
      expect(callbackCompleted).toBe(0);
      expect(exitSpy).not.toHaveBeenCalled();
      release();
      await finalized;
      expect(callbackCompleted).toBe(1);
      await c.finishGracefulShutdown();
      expect(callbackStarted).toBe(1);
      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      release();
      exitSpy.mockRestore();
    }
  });

  test('SIGINT requests stop but never independently reports completed custody', async () => {
    const c = isolatedController();
    const emitter = new EventEmitter();
    const executed = jest.fn(async () => {});
    c.onShutdown(executed);
    c.installShutdownHandlers(emitter);
    emitter.emit('SIGINT');
    expect(c.isShutdownRequested()).toBe(true);
    expect(executed).not.toHaveBeenCalled();
    await c.finishGracefulShutdown();
    expect(executed).toHaveBeenCalledTimes(1);
  });

  test('failed cleanup is not treated as a successful shutdown', async () => {
    const c = isolatedController();
    const emitter = new EventEmitter();
    c.onShutdown(async () => { throw new Error('RECOVERY_INCOMPLETE'); });
    c.installShutdownHandlers(emitter);
    emitter.emit('SIGTERM');
    await expect(c.finishGracefulShutdown()).rejects.toThrow('RECOVERY_INCOMPLETE');
    await expect(c.finishGracefulShutdown()).rejects.toThrow('RECOVERY_INCOMPLETE');
  });

  test('keyboard and worker entrypoints have no direct exit on interrupt', () => {
    const root = path.resolve(__dirname, '../../src');
    const keyboard = fs.readFileSync(path.join(root, 'startTrading.ts'), 'utf8');
    const worker = fs.readFileSync(path.join(root, 'sessionRunner.ts'), 'utf8');
    const cli = fs.readFileSync(path.join(root, 'index.ts'), 'utf8');
    expect(keyboard).not.toMatch(/process\.exit\s*\(/);
    expect(keyboard).toContain('requestShutdown()');
    expect(worker).toContain("process.on('SIGINT', handleStopSignal)");
    expect(cli).toContain('await finishGracefulShutdown()');
    expect(cli).toContain('stopListeningForPauseCommand()');
  });
});
