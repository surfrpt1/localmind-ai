import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LoadedModelState } from '../inference/InferenceEngine';
import { ThemePalette } from '../theme/tokens';
import { Conversation, InstalledModel } from '../types';

export interface ConversationDrawerProps {
  visible: boolean;
  docked: boolean;
  width: number;
  conversations: Conversation[];
  activeConversationId: string | null;
  loadedModel: LoadedModelState | null;
  loadedModelMeta: InstalledModel | null;
  theme: ThemePalette;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onCreateConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onOpenOverview?: () => void;
  onOpenModels?: () => void;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

const DrawerBody: React.FC<
  Omit<ConversationDrawerProps, 'visible' | 'docked' | 'width'> & {
    showCloseButton: boolean;
    dockedMode: boolean;
  }
> = ({
  conversations,
  activeConversationId,
  loadedModel,
  loadedModelMeta,
  theme,
  showCloseButton,
  dockedMode,
  onClose,
  onSelectConversation,
  onCreateConversation,
  onDeleteConversation,
  onOpenOverview,
  onOpenModels,
}) => {
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, filter]);

  return (
    <View style={[styles.body, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={[styles.header, { borderColor: theme.borderSubtle }]}>
        <View style={styles.brandBlock}>
          <Text style={[styles.brandTitle, { color: theme.textPrimary }]} numberOfLines={1}>
            LocalMind AI
          </Text>
          <Text style={[styles.brandSub, { color: theme.textMuted }]} numberOfLines={1}>
            Offline · On-Device
          </Text>
        </View>
        {(showCloseButton || dockedMode) && (
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={dockedMode ? 'Collapse conversation sidebar' : 'Close conversation drawer'}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={[styles.closeBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Text style={[styles.closeText, { color: theme.textSecondary }]}>
              {dockedMode ? '‹' : '✕'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <TouchableOpacity
        style={[styles.newChatBtn, { backgroundColor: theme.accent }]}
        onPress={() => {
          onCreateConversation();
          if (showCloseButton) onClose();
        }}
      >
        <Text style={[styles.newChatText, { color: theme.accentText }]}>+ New Conversation</Text>
      </TouchableOpacity>

      {conversations.length >= 3 && (
        <TextInput
          value={filter}
          onChangeText={setFilter}
          placeholder="Filter history..."
          placeholderTextColor={theme.textMuted}
          style={[
            styles.searchInput,
            {
              backgroundColor: theme.bg,
              borderColor: theme.border,
              color: theme.textPrimary,
            },
          ]}
        />
      )}

      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
        Conversations ({filtered.length})
      </Text>

      <FlatList
        data={filtered}
        keyExtractor={(c: Conversation) => c.id}
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
            {conversations.length === 0
              ? 'No conversations yet. Start a new chat above.'
              : 'No matching conversations.'}
          </Text>
        }
        renderItem={({ item }: { item: Conversation }) => {
          const active = item.id === activeConversationId;
          return (
            <TouchableOpacity
              onPress={() => {
                onSelectConversation(item.id);
                if (showCloseButton) onClose();
              }}
              style={[
                styles.convRow,
                {
                  backgroundColor: active ? theme.surfaceElevated : 'transparent',
                  borderColor: active ? theme.border : 'transparent',
                },
              ]}
            >
              <View style={styles.convMain}>
                <Text
                  style={[
                    styles.convTitle,
                    { color: active ? theme.textPrimary : theme.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <Text style={[styles.convDate, { color: theme.textMuted }]}>
                  {formatShortDate(item.updatedAt)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => onDeleteConversation(item.id)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.deleteBtn}
              >
                <Text style={[styles.deleteText, { color: theme.danger }]}>Delete</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          );
        }}
      />

      <View style={[styles.footer, { borderColor: theme.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => {
            onOpenModels?.();
            if (showCloseButton) onClose();
          }}
          style={[styles.statusCard, { backgroundColor: theme.bg, borderColor: theme.border }]}
        >
          <View style={styles.statusHeader}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: loadedModel ? theme.success : theme.textMuted },
              ]}
            />
            <Text style={[styles.statusTitle, { color: theme.textPrimary }]} numberOfLines={1}>
              {loadedModelMeta ? loadedModelMeta.name : 'No model loaded'}
            </Text>
          </View>
          <Text style={[styles.statusMeta, { color: theme.textMuted }]} numberOfLines={1}>
            {loadedModel
              ? `${loadedModel.activeBackend} · ${loadedModel.config.contextLength} ctx`
              : 'Tap to open Model Library'}
          </Text>
        </TouchableOpacity>

        {onOpenOverview && (
          <TouchableOpacity
            onPress={() => {
              onOpenOverview();
              if (showCloseButton) onClose();
            }}
            style={[styles.overviewLink, { borderColor: theme.border }]}
          >
            <Text style={[styles.overviewLinkText, { color: theme.textSecondary }]}>
              Device Overview
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

export const ConversationDrawer: React.FC<ConversationDrawerProps> = (props) => {
  if (props.docked) {
    if (!props.visible) return null;
    return (
      <View style={[styles.dockedContainer, { width: props.width }]}>
        <DrawerBody {...props} showCloseButton={false} dockedMode />
      </View>
    );
  }

  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
      statusBarTranslucent
    >
      <View style={styles.modalRoot}>
        <SafeAreaView
          style={[
            styles.drawerSheet,
            {
              width: Math.min(280, Math.round(props.width * 0.78)),
              backgroundColor: props.theme.surface,
            },
          ]}
        >
          <DrawerBody {...props} showCloseButton dockedMode={false} />
        </SafeAreaView>
        <Pressable
          style={[styles.backdrop, { backgroundColor: props.theme.overlayBackdrop }]}
          onPress={props.onClose}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  dockedContainer: {
    height: '100%',
    flexShrink: 0,
  },
  modalRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  drawerSheet: {
    height: '100%',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  backdrop: {
    flex: 1,
  },
  body: {
    flex: 1,
    borderRightWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    marginBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  brandBlock: {
    flex: 1,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  brandSub: {
    fontSize: 11,
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 18,
  },
  newChatBtn: {
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginBottom: 10,
  },
  newChatText: {
    fontWeight: '700',
    fontSize: 13,
  },
  searchInput: {
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  list: {
    flex: 1,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    paddingVertical: 12,
  },
  convRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 4,
  },
  convMain: {
    flex: 1,
    marginRight: 6,
  },
  convTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  convDate: {
    fontSize: 11,
    marginTop: 2,
  },
  deleteBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  deleteText: {
    fontSize: 11,
    fontWeight: '600',
  },
  footer: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 8,
    gap: 8,
  },
  statusCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 9,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusTitle: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  statusMeta: {
    fontSize: 11,
    marginTop: 3,
  },
  overviewLink: {
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
  },
  overviewLinkText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
