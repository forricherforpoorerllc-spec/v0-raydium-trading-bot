/** Exact alias compatibility for old CLI journals; no network/broadcast. */
import {journalSessionIds} from '../../src/sessionIdentity';
describe('canonical and historical custody/trade journal identity',()=>{
  test('canonical session and old doubly-escaped CLI alias are both checked',()=>{
    expect(journalSessionIds('Alpha_12.10_session.json')).toEqual([
      'Alpha_12.10','Alpha_12.10_session.json',
    ]);
  });
  test('standalone has only one identity',()=>{
    expect(journalSessionIds()).toEqual(['standalone']);
    expect(journalSessionIds('standalone')).toEqual(['standalone']);
  });
  test('invalid path traversal and unsafe filenames reject before any action',()=>{
    expect(()=>journalSessionIds('../Alpha_session.json')).toThrow('JOURNAL_INVALID_SESSION_FILENAME');
    expect(()=>journalSessionIds('Alpha_session.json.bak')).toThrow('JOURNAL_INVALID_SESSION_FILENAME');
    expect(()=>journalSessionIds('space here_session.json')).toThrow('JOURNAL_INVALID_SESSION_FILENAME');
  });
  test('long historical filename impossible for journal is omitted, canonical retained',()=>{
    const name='a'.repeat(120)+'_session.json';
    expect(journalSessionIds(name)).toEqual(['a'.repeat(120)]);
  });
});
