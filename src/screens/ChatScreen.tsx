import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChatComposer } from '../components/ChatComposer';
import { ConversationDrawer } from '../components/ConversationDrawer';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { ModelSwitcherModal } from '../components/ModelSwitcherModal';
import { ThinkingSection } from '../components/ThinkingSection';
import { useAppStore } from '../state/useAppStore';
import { formatBytes } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';
import { ChatMessage } from '../types';

export interface ChatScreenProps {
  onNavigate?: (tab: string) => void;
}

const STARTER_PROMPTS = [
  'Summarize the key differences between Q4_K_M and Q8_0 GGUF quantization.',
  'Write a clean TypeScript helper to debounce async search queries.',
  'Draft a concise checklist for preparing a mobile app release.',
];

export const ChatScreen: React.FC<ChatScreenProps> = ({ onNavigate }) => {
  const {
    theme,
    width,
    isTablet,
    isCompactPhone,
    sidebarWidth,
    showPersistentSidebar,
    contentMaxWidth,
    horizontalPadding,
  } = useResponsiveLayout();

  const [input, setInput] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

  const listRef = useRef<{ scrollToEnd?: (opts?: { animated?: boolean }) => void } | null>(null);

  const installedModels = useAppStore((s) => s.installedModels);
  const loadedModel = useAppStore((s) => s.loadedModel);
  const loadedModelMeta = useAppStore((s) => s.loadedModelMeta);
  const loadingProgress = useAppStore((s) => s.loadingProgress);
  const deviceProfile = useAppStore((s) => s.deviceProfile);
  const conversations = useAppStore((s) => s.conversations);
  const activeConversationId = useAppStore((s) => s.activeConversationId);
  const messages = useAppStore((s) => s.messages);
  const personas = useAppStore((s) => s.personas);
  const isGenerating = useAppStore((s) => s.isGenerating);
  const streamingText = useAppStore((s) => s.streamingText);
  const streamingReasoning = useAppStore((s) => s.streamingReasoning);
  const isStreamingThinking = useAppStore((s) => s.isStreamingThinking);
  const liveTokensPerSec = useAppStore((s) => s.liveTokensPerSec);
  const lastError = useAppStore((s) => s.lastError);

  const createConversation = useAppStore((s) => s.createConversation);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const deleteConversation = useAppStore((s) => s.deleteConversation);
  const loadModelWithTier = useAppStore((s) => s.loadModelWithTier);
  const unloadCurrentModel = useAppStore((s) => s.unloadCurrentModel);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const stopGeneration = useAppStore((s) => s.stopGeneration);
  const editMessageAndRegenerate = useAppStore((s) => s.editMessageAndRegenerate);
  const regenerateLastResponse = useAppStore((s) => s.regenerateLastResponse);
  const clearError = useAppStore((s) => s.clearError);

  useEffect(() => {
    if (messages.length > 0 || isGenerating) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd?.({ animated: true });
      }, 80);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [messages.length, isGenerating]);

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

  const handleCopyMessage = (msg: ChatMessage) => {
    Clipboard.setString(msg.content);
    setCopiedMessageId(msg.id);
    setTimeout(() => {
      setCopiedMessageId((curr) => (curr === msg.id ? null : curr));
    }, 1800);
  };

  const handleToggleHistory = () => {
    if (showPersistentSidebar) {
      setSidebarCollapsed((prev) => !prev);
    } else {
      setDrawerOpen(true);
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    const isCopied = copiedMessageId === item.id;
    const bubbleTextColor =
      isUser && theme.mode === 'light' ? '#FFFFFF' : theme.textPrimary;

    return (
      <View
        style={[
          styles.messageRow,
          {
            alignItems: isUser ? 'flex-end' : 'flex-start',
            maxWidth: contentMaxWidth,
          },
        ]}
      >
        <View
          style={[
            styles.bubble,
            isUser ? styles.userBubble : styles.assistantBubble,
            {
              backgroundColor: isUser ? theme.userBubbleBg : theme.assistantBubbleBg,
              borderColor: isUser ? theme.userBubbleBorder : theme.border,
              maxWidth: isUser ? (isTablet ? '72%' : '86%') : '100%',
            },
          ]}
        >
          <View style={styles.bubbleHeader}>
            <Text
              style={[
                styles.roleTag,
                {
                  color:
                    isUser && theme.mode === 'light'
                      ? 'rgba(255,255,255,0.85)'
                      : isUser
                        ? theme.accent
                        : theme.textSecondary,
                },
              ]}
            >
              {isUser ? 'You' : loadedModelMeta?.name ?? 'LocalMind AI'}
            </Text>
            {item.metrics && (
              <Text style={[styles.metricsBadge, { color: theme.textMuted }]}>
                {item.metrics.generationTokensPerSecond} tok/s · {item.metrics.generatedTokens} tok
              </Text>
            )}
          </View>

          <View style={styles.contentArea}>
            {!isUser && item.reasoningContent && item.reasoningContent.trim().length > 0 && (
              <ThinkingSection reasoning={item.reasoningContent} theme={theme} />
            )}

            {item.content.length > 0 && (
              <MarkdownRenderer
                content={item.content}
                theme={theme}
                textColor={bubbleTextColor}
              />
            )}
          </View>

          <View
            style={[
              styles.msgActions,
              {
                borderTopColor:
                  isUser && theme.mode === 'light'
                    ? 'rgba(255,255,255,0.22)'
                    : theme.borderSubtle,
              },
            ]}
          >
            <TouchableOpacity
              onPress={() => handleCopyMessage(item)}
              accessibilityRole="button"
              accessibilityLabel="Copy message"
              style={styles.actionBtn}
              hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
            >
              <Text
                style={[
                  styles.actionLink,
                  {
                    color:
                      isUser && theme.mode === 'light'
                        ? '#CCFBF1'
                        : isCopied
                          ? theme.success
                          : theme.accent,
                  },
                ]}
              >
                {isCopied ? 'Copied' : 'Copy'}
              </Text>
            </TouchableOpacity>

            {isUser ? (
              <TouchableOpacity
                onPress={() => {
                  setEditingMessageId(item.id);
                  setInput(item.content);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit message"
                style={styles.actionBtn}
                hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
              >
                <Text
                  style={[
                    styles.actionLink,
                    { color: isUser && theme.mode === 'light' ? '#CCFBF1' : theme.accent },
                  ]}
                >
                  Edit
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                disabled={isGenerating}
                onPress={() => regenerateLastResponse(item.id)}
                accessibilityRole="button"
                accessibilityLabel="Regenerate response"
                style={styles.actionBtn}
                hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
              >
                <Text
                  style={[
                    styles.actionLink,
                    { color: isGenerating ? theme.textMuted : theme.accent },
                  ]}
                >
                  Regenerate
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    );
  };

  const renderEmptyState = () => (
    <View style={[styles.emptyWrap, { maxWidth: contentMaxWidth }]}>
      <View style={[styles.privacyPill, { backgroundColor: theme.accentSoft }]}>
        <Text style={[styles.privacyText, { color: theme.accent }]}>
          100% On-Device · Offline GGUF Inference
        </Text>
      </View>

      <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
        {loadedModelMeta ? `Ready with ${loadedModelMeta.name}` : 'LocalMind AI'}
      </Text>
      <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
        {loadedModel && loadedModelMeta
          ? `Running locally on ${loadedModel.activeBackend} (${loadedModelMeta.quantization}, ${loadedModel.config.contextLength} ctx). Conversations stay private in local SQLite storage.`
          : 'Import a local GGUF model or download one from Hugging Face to start chatting completely offline.'}
      </Text>

      {!loadedModel ? (
        <View style={styles.emptyCtas}>
          {installedModels.length > 0 ? (
            <TouchableOpacity
              style={[styles.primaryCta, { backgroundColor: theme.accent }]}
              onPress={() => setModelModalOpen(true)}
            >
              <Text style={[styles.primaryCtaText, { color: theme.accentText }]}>
                Load an Installed Model ({installedModels.length})
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[
              installedModels.length > 0 ? styles.secondaryCta : styles.primaryCta,
              installedModels.length > 0
                ? { borderColor: theme.border, backgroundColor: theme.surface }
                : { backgroundColor: theme.accent },
            ]}
            onPress={() => onNavigate?.('Models')}
          >
            <Text
              style={[
                styles.primaryCtaText,
                {
                  color:
                    installedModels.length > 0 ? theme.textPrimary : theme.accentText,
                },
              ]}
            >
              Open Model Library
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.startersWrap}>
          <Text style={[styles.startersLabel, { color: theme.textMuted }]}>Try a prompt</Text>
          {STARTER_PROMPTS.map((prompt) => (
            <TouchableOpacity
              key={prompt}
              onPress={() => setInput(prompt)}
              style={[
                styles.starterCard,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.starterText, { color: theme.textPrimary }]}>{prompt}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ConversationDrawer
        visible={showPersistentSidebar ? !sidebarCollapsed : drawerOpen}
        docked={showPersistentSidebar}
        width={showPersistentSidebar ? sidebarWidth : width}
        conversations={conversations}
        activeConversationId={activeConversationId}
        loadedModel={loadedModel}
        loadedModelMeta={loadedModelMeta}
        theme={theme}
        onClose={() => setDrawerOpen(false)}
        onSelectConversation={(id) => selectConversation(id)}
        onCreateConversation={() => createConversation(personas[0]?.id)}
        onDeleteConversation={(id) => deleteConversation(id)}
        onOpenOverview={onNavigate ? () => onNavigate('Home') : undefined}
        onOpenModels={onNavigate ? () => onNavigate('Models') : undefined}
      />

      <KeyboardAvoidingView
        style={styles.chatPane}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
      >
        <View
          style={[
            styles.topHeader,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              paddingHorizontal: isCompactPhone ? 10 : 14,
            },
          ]}
        >
          <TouchableOpacity
            onPress={handleToggleHistory}
            accessibilityLabel="Toggle conversation history"
            style={[styles.iconBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Text style={[styles.iconGlyph, { color: theme.textPrimary }]}>☰</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setModelModalOpen(true)}
            accessibilityLabel="Switch or inspect local model"
            style={[
              styles.modelPill,
              {
                backgroundColor: theme.bg,
                borderColor: loadedModel ? theme.accent : theme.border,
              },
            ]}
          >
            <View
              style={[
                styles.modelDot,
                {
                  backgroundColor: isGenerating
                    ? theme.warning
                    : loadedModel
                      ? theme.success
                      : theme.textMuted,
                },
              ]}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.modelPillTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                {loadedModelMeta ? loadedModelMeta.name : 'Select Local Model'}
              </Text>
              <Text style={[styles.modelPillMeta, { color: theme.textMuted }]} numberOfLines={1}>
                {loadedModel && loadedModelMeta
                  ? `${loadedModelMeta.quantization} · ${loadedModel.activeBackend}${
                      liveTokensPerSec !== null ? ` · ${liveTokensPerSec} tok/s` : ''
                    }`
                  : deviceProfile?.availableRamBytes
                    ? `Free RAM: ${formatBytes(deviceProfile.availableRamBytes)}`
                    : 'Tap to load GGUF'}
              </Text>
            </View>
            <Text style={[styles.chevron, { color: theme.textMuted }]}>▾</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => createConversation(personas[0]?.id)}
            accessibilityLabel="New conversation"
            style={[styles.iconBtn, { backgroundColor: theme.accentSoft }]}
          >
            <Text style={[styles.iconGlyph, { color: theme.accent }]}>＋</Text>
          </TouchableOpacity>
        </View>

        {loadingProgress !== null && (
          <View
            style={[
              styles.loadingStrip,
              { backgroundColor: theme.accentSoft, borderColor: theme.accent },
            ]}
          >
            <ActivityIndicator size="small" color={theme.accent} />
            <Text style={[styles.loadingStripText, { color: theme.textPrimary }]}>
              Loading GGUF model: {Math.round(loadingProgress)}%
            </Text>
          </View>
        )}

        {lastError && (
          <View
            style={[
              styles.errorBar,
              { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
            ]}
          >
            <Text style={[styles.errorText, { color: theme.danger }]}>{lastError}</Text>
            <TouchableOpacity onPress={clearError}>
              <Text style={[styles.dismissText, { color: theme.danger }]}>Dismiss</Text>
            </TouchableOpacity>
          </View>
        )}

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m: ChatMessage) => m.id}
          renderItem={renderMessage}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (isGenerating) {
              listRef.current?.scrollToEnd?.({ animated: false });
            }
          }}
          contentContainerStyle={[
            styles.listContent,
            {
              paddingHorizontal: horizontalPadding,
              flexGrow: 1,
              alignItems: 'center',
            },
          ]}
          ListEmptyComponent={!isGenerating ? renderEmptyState : null}
          ListFooterComponent={
            isGenerating ? (
              <View style={[styles.messageRow, styles.streamingRow, { maxWidth: contentMaxWidth }]}>
                <View
                  style={[
                    styles.bubble,
                    styles.assistantBubble,
                    styles.streamingBubble,
                    {
                      backgroundColor: theme.assistantBubbleBg,
                      borderColor: theme.accent,
                    },
                  ]}
                >
                  <View style={[styles.bubbleHeader, styles.streamingHeader]}>
                    <Text style={[styles.roleTag, { color: theme.accent }]}>
                      {isStreamingThinking ? 'Thinking locally' : 'Generating locally'}
                      {liveTokensPerSec !== null ? ` · ${liveTokensPerSec} tok/s` : '…'}
                    </Text>
                    <ActivityIndicator size="small" color={theme.accent} />
                  </View>

                  <View style={styles.contentArea}>
                    {(streamingReasoning.length > 0 || isStreamingThinking) && (
                      <ThinkingSection
                        reasoning={streamingReasoning}
                        isStreaming={isStreamingThinking}
                        theme={theme}
                      />
                    )}
                    {streamingText.length > 0 && (
                      <MarkdownRenderer content={streamingText} theme={theme} />
                    )}
                  </View>
                </View>
              </View>
            ) : null
          }
        />

        <ChatComposer
          value={input}
          onChangeText={setInput}
          onSend={handleSend}
          onStop={() => stopGeneration()}
          isGenerating={isGenerating}
          hasLoadedModel={Boolean(loadedModel)}
          editingMessageId={editingMessageId}
          onCancelEdit={() => {
            setEditingMessageId(null);
            setInput('');
          }}
          theme={theme}
          maxWidth={contentMaxWidth}
        />
      </KeyboardAvoidingView>

      <ModelSwitcherModal
        visible={modelModalOpen}
        installedModels={installedModels}
        loadedModel={loadedModel}
        loadedModelMeta={loadedModelMeta}
        deviceProfile={deviceProfile}
        loadingProgress={loadingProgress}
        theme={theme}
        isTablet={isTablet}
        onClose={() => setModelModalOpen(false)}
        onLoadModel={loadModelWithTier}
        onUnloadModel={unloadCurrentModel}
        onOpenModelLibrary={() => onNavigate?.('Models')}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  chatPane: { flex: 1 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingVertical: 9,
    gap: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: {
    fontSize: 17,
    fontWeight: '700',
  },
  modelPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 6,
    gap: 8,
  },
  modelDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modelPillTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  modelPillMeta: {
    fontSize: 11,
    marginTop: 1,
  },
  chevron: {
    fontSize: 12,
    fontWeight: '700',
  },
  loadingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  loadingStripText: {
    fontSize: 12,
    fontWeight: '600',
  },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    gap: 10,
  },
  errorText: {
    fontSize: 12,
    flex: 1,
  },
  dismissText: {
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    paddingVertical: 14,
  },
  messageRow: {
    width: '100%',
    marginBottom: 12,
  },
  bubble: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 13,
    overflow: 'hidden',
  },
  userBubble: {
    borderBottomRightRadius: 4,
  },
  assistantBubble: {
    borderBottomLeftRadius: 4,
  },
  streamingRow: {
    marginTop: 2,
  },
  streamingBubble: {
    width: '100%',
  },
  streamingHeader: {
    marginBottom: 10,
  },
  bubbleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  contentArea: {
    width: '100%',
    flexShrink: 1,
  },
  roleTag: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  metricsBadge: {
    fontSize: 10,
    fontWeight: '600',
  },
  msgActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 12,
    paddingTop: 8,
    minHeight: 34,
    borderTopWidth: 1,
  },
  actionBtn: {
    paddingVertical: 4,
    paddingHorizontal: 4,
    minHeight: 28,
    justifyContent: 'center',
  },
  actionLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyWrap: {
    width: '100%',
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 32,
  },
  privacyPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 14,
  },
  privacyText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 460,
    marginTop: 8,
  },
  emptyCtas: {
    width: '100%',
    maxWidth: 340,
    gap: 10,
    marginTop: 22,
  },
  primaryCta: {
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  secondaryCta: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  primaryCtaText: {
    fontSize: 14,
    fontWeight: '700',
  },
  startersWrap: {
    width: '100%',
    maxWidth: 520,
    marginTop: 22,
    gap: 8,
  },
  startersLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  starterCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  starterText: {
    fontSize: 13,
    lineHeight: 19,
  },
});
