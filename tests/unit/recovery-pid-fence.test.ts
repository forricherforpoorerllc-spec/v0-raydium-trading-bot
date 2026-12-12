/** Offline PID-exclusivity acceptance. No RPC calls or live transactions. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { acquireRecoveryPidFence } from '../../src/recoveryFence';

describe('CLI wallet recovery uses the same exclusive PID fence as dashboard', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'custody-recovery-fence-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('atomic lock blocks duplicate recovery while preserving the owner marker', () => {
    const release = acquireRecoveryPidFence(dir, 'Alpha');
    const p = path.join(dir, 'Alpha.pid');
    const owner = fs.readFileSync(p, 'utf8');
    expect(owner).toMatch(/^recovery:/);
    expect(() => acquireRecoveryPidFence(dir, 'Alpha')).toThrow('CUSTODY_RECOVERY_PID_FENCE_PRESENT');
    expect(fs.readFileSync(p, 'utf8')).toBe(owner);
    release();
    expect(fs.existsSync(p)).toBe(false);
    release();
  });

  test('existing dashboard worker is never overwritten by manual recovery', () => {
    const p = path.join(dir, 'Alpha.pid');
    fs.writeFileSync(p, '31264');
    expect(() => acquireRecoveryPidFence(dir, 'Alpha')).toThrow('CUSTODY_RECOVERY_PID_FENCE_PRESENT');
    expect(fs.readFileSync(p, 'utf8')).toBe('31264');
  });

  test('tampered marker cannot be deleted by a stale recovery handler', () => {
    const release = acquireRecoveryPidFence(dir, 'Alpha');
    const p = path.join(dir, 'Alpha.pid');
    fs.writeFileSync(p, 'new-owner');
    expect(release).toThrow('CUSTODY_RECOVERY_FENCE_OWNERSHIP_CHANGED');
    expect(fs.readFileSync(p, 'utf8')).toBe('new-owner');
  });

  test('rejects traversal and invalid session names before filesystem writes', () => {
    for (const invalid of ['.', '..', '../Alpha', '/tmp/Alpha', 'has spaces', '']) {
      expect(() => acquireRecoveryPidFence(dir, invalid)).toThrow('CUSTODY_RECOVERY_INVALID_FENCE_ID');
    }
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
