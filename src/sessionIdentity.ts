/**
 * Consistent, bounded journal identity for CLI and dashboard sessions.
 *
 * Older CLI code mistakenly used a doubly escaped dot in its suffix regex,
 * so it wrote journal entries under the full *_session.json filename. Both
 * identities MUST be reconciled before any new trades or custody recovery.
 */
export function journalSessionIds(sessionFile?: string): string[] {
  if (!sessionFile || sessionFile === 'standalone') return ['standalone'];
  if (!/^[A-Za-z0-9_.-]+_session\.json$/.test(sessionFile)) {
    throw new Error('JOURNAL_INVALID_SESSION_FILENAME');
  }
  const canonical = sessionFile.slice(0, -'_session.json'.length);
  if (!canonical || canonical.length > 128) {
    throw new Error('JOURNAL_INVALID_SESSION_ID');
  }
  // Both journal implementations enforce a 128-character maximum. If a
  // historical filename was longer, it could not have been persisted.
  const historical = sessionFile.length <= 128 ? [sessionFile] : [];
  return [canonical, ...historical.filter(id => id !== canonical)];
}
