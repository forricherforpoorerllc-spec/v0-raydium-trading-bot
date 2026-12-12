/** The original application entrypoint must not expose unrequested trading menus. */
import * as fs from 'fs';
import * as path from 'path';

describe('original bot entry menu preserved', () => {
  test('main menu retains its original four options, without extra trading modes', () => {
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/index.ts'),'utf8');
    expect(source).toContain('[1] Start a new session');
    expect(source).toContain('[2] Restart session from a specific point');
    expect(source).toContain('[3] Launch a new token');
    expect(source).toContain('[4] Freeze / Thaw token accounts');
    expect(source).not.toContain('[5] Buy / Sell');
    expect(source).not.toContain('[6] Buy / Sell');
    expect(source).not.toContain('runSpotTradeMenu');
    expect(source).not.toContain("from './spotMenu'");
    // Session-level journal reconciliation remains available.
    expect(source).toContain('requireResolvedForwardWallets([');
  });
});
