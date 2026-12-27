import React, { useState } from 'react';
import {
  Clipboard,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { StatusBanner } from '../components/StatusBanner';
import { useAppStore } from '../state/useAppStore';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';
import { ChatMessage, Conversation } from '../types';

export const ChatScreen: React.FC = () => {
  const { theme, isTablet, sidebarWidth } = useResponsiveLayout();
  const [input, setInput] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);

  const loadedModel = useAppStore((s) => s.loadedModel);
  const loadedModelMeta = useAppStore((s) => s.loadedModelMeta);
  const deviceProfile = useAppStore((s) => s.deviceProfile);
  const conversations = useAppStore((s) => s.conversations);
  const activeConversationId = useAppStore((s) => s.activeConversationId);
  const messages = useAppStore((s) => s.messages);
  const personas = useAppStore((s) => s.personas);
  const isGenerating = useAppStore((s) => s.isGenerating);
  const streamingText = useAppStore((s) => s.streamingText);
  const liveTokensPerSec = useAppStore((s) => s.liveTokensPerSec);
  const lastError = useAppStore((s) => s.lastError);

  const createConversation = useAppStore((s) => s.createConversation);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const deleteConversation = useAppStore((s) => s.deleteConversation);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const stopGeneration = useAppStore((s) => s.stopGeneration);
  const editMessageAndRegenerate = useAppStore((s) => s.editMessageAndRegenerate);
  const regenerateLastResponse = useAppStore((s) => s.regenerateLastResponse);

  const handleSend = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    if (editingMessageId) {
      const targetId = editingMessageId;
      setEditingMessageId(null);
      await editMessageAndRegenerate(targetId, text);
    } else {
      await sendMessage(text);
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    return (
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: isUser ? theme.accentSoft : theme.surface,
            borderColor: theme.border,
            alignSelf: isUser ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        <Text style={[styles.roleTag, { color: theme.textMuted }]}>
          {isUser ? 'You' : loadedModelMeta?.name ?? 'LocalMind'}
        </Text>
        <MarkdownRenderer content={item.content} theme={theme} />
        <View style={styles.msgActions}>
          <TouchableOpacity onPress={() => Clipboard.setString(item.content)}>
            <Text style={[styles.actionLink, { color: theme.accent }]}>Copy</Text>
          </TouchableOpacity>
          {isUser ? (
            <TouchableOpacity
              onPress={() => {
                setEditingMessageId(item.id);
                setInput(item.content);
              }}
            >
              <Text style={[styles.actionLink, { color: theme.accent }]}>Edit</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => regenerateLastResponse()}>
              <Text style={[styles.actionLink, { color: theme.accent }]}>Regenerate</Text>
            </TouchableOpacity>
          )}
          {item.metrics && (
            <Text style={[styles.metricsText, { color: theme.textMuted }]}>
              {item.metrics.generationTokensPerSecond} tok/s · {item.metrics.generatedTokens} tok
            </Text>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      {isTablet && (
        <View style={[styles.sidebar, { width: sidebarWidth, backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TouchableOpacity
            style={[styles.newChatBtn, { backgroundColor: theme.accent }]}
            onPress={() => createConversation(personas[0]?.id)}
          >
            <Text style={styles.newChatText}>+ New Conversation</Text>
          </TouchableOpacity>
          <FlatList
            data={conversations}
            keyExtractor={(c: Conversation) => c.id}
            renderItem={({ item }: { item: Conversation }) => (
              <TouchableOpacity
                onPress={() => selectConversation(item.id)}
                style={[
                  styles.convItem,
                  {
                    backgroundColor:
                      item.id === activeConversationId ? theme.surfaceElevated : 'transparent',
                  },
                ]}
              >
                <Text style={[styles.convTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                  {item.title}
                </Text>
                <TouchableOpacity onPress={() => deleteConversation(item.id)}>
                  <Text style={[styles.deleteLink, { color: theme.danger }]}>Delete</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      <KeyboardAvoidingView
        style={styles.chatPane}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <StatusBanner
          loadedModel={loadedModel}
          modelMeta={loadedModelMeta}
          liveTokensPerSec={liveTokensPerSec}
          availableRamBytes={deviceProfile?.availableRamBytes ?? null}
          theme={theme}
        />

        {lastError && (
          <View style={[styles.errorBar, { backgroundColor: theme.surfaceElevated }]}>
            <Text style={{ color: theme.danger, fontSize: 12 }}>{lastError}</Text>
          </View>
        )}

        <FlatList
          data={messages}
          keyExtractor={(m: ChatMessage) => m.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          ListFooterComponent={
            isGenerating ? (
              <View style={[styles.bubble, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
                <Text style={[styles.roleTag, { color: theme.accent }]}>
                  Generating locally{liveTokensPerSec ? ` · ${liveTokensPerSec} tok/s` : '...'}
                </Text>
                <MarkdownRenderer content={streamingText || '...'} theme={theme} />
              </View>
            ) : null
          }
        />

        <View style={[styles.composer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={
              editingMessageId
                ? 'Edit message and regenerate...'
                : 'Message LocalMind AI (runs 100% offline)...'
            }
            placeholderTextColor={theme.textMuted}
            multiline
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]}
          />
          {isGenerating ? (
            <TouchableOpacity
              style={[styles.sendBtn, { backgroundColor: theme.danger }]}
              onPress={() => stopGeneration()}
            >
              <Text style={styles.sendText}>Stop</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.sendBtn, { backgroundColor: theme.accent }]}
              onPress={handleSend}
            >
              <Text style={styles.sendText}>{editingMessageId ? 'Update' : 'Send'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  sidebar: { borderRightWidth: 1, padding: 12 },
  newChatBtn: { borderRadius: 10, padding: 10, alignItems: 'center', marginBottom: 12 },
  newChatText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  convItem: { padding: 10, borderRadius: 8, marginBottom: 4, flexDirection: 'row', justifyContent: 'space-between' },
  convTitle: { fontSize: 13, fontWeight: '600', flex: 1, marginRight: 6 },
  deleteLink: { fontSize: 11, fontWeight: '600' },
  chatPane: { flex: 1 },
  errorBar: { padding: 10 },
  listContent: { padding: 14 },
  bubble: { maxWidth: '88%', borderRadius: 14, borderWidth: 1, padding: 12, marginBottom: 10 },
  roleTag: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  msgActions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  actionLink: { fontSize: 12, fontWeight: '600' },
  metricsText: { fontSize: 11 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: 10, borderTopWidth: 1, gap: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, maxHeight: 120, fontSize: 14 },
  sendBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  sendText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
});
