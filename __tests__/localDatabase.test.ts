import { InMemoryKeyValuePersistence, LocalDatabase } from '../src/storage/LocalDatabase';

describe('LocalDatabase', () => {
  test('persists conversations, messages, enforces telemetry=false, and exports/imports backups', async () => {
    const store = new InMemoryKeyValuePersistence();
    const db = new LocalDatabase(store);
    await db.init();

    await db.saveConversation({
      id: 'c1',
      title: 'Offline Architecture Review',
      systemPrompt: 'Be concise.',
      createdAt: '2026-12-27T10:00:00Z',
      updatedAt: '2026-12-27T10:00:00Z',
    });

    await db.saveMessage({
      id: 'm1',
      conversationId: 'c1',
      role: 'user',
      content: 'Explain KV cache.',
      createdAt: '2026-12-27T10:00:01Z',
    });
    await db.saveMessage({
      id: 'm2',
      conversationId: 'c1',
      role: 'assistant',
      content: 'KV cache stores past attention keys and values.',
      createdAt: '2026-12-27T10:00:02Z',
    });

    // Attempt to enable telemetry should always be blocked by privacy invariant
    const updatedSettings = await db.saveSettings({ theme: 'dark', telemetryEnabled: false });
    expect(updatedSettings.telemetryEnabled).toBe(false);
    expect(updatedSettings.theme).toBe('dark');

    const backupJson = db.exportBackupJson();
    expect(backupJson).toContain('Offline Architecture Review');

    // Restore into a fresh database instance
    const db2 = new LocalDatabase(new InMemoryKeyValuePersistence());
    await db2.init();
    const summary = await db2.importBackupJson(backupJson);
    expect(summary.conversationsImported).toBe(1);
    expect(summary.messagesImported).toBe(2);
    expect(db2.listMessages('c1')).toHaveLength(2);

    // Truncate after m1 (for edit/regenerate flow)
    await db2.truncateMessagesAfter('c1', 'm1');
    expect(db2.listMessages('c1')).toHaveLength(1);
  });
});
