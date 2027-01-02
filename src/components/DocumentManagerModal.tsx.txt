import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SUPPORTED_DOCUMENT_FORMATS } from '../documents/DocumentValidation';
import { formatBytes, ThemePalette } from '../theme/tokens';
import { LocalDocument } from '../types';

export interface DocumentManagerModalProps {
  visible: boolean;
  documents: LocalDocument[];
  attachedDocumentIds: string[];
  referenceCounts: Record<string, number>;
  isImporting: boolean;
  error: string | null;
  warning?: string | null;
  hasActiveConversation: boolean;
  theme: ThemePalette;
  isTablet: boolean;
  onClose: () => void;
  onImport: () => void;
  onAttach: (documentId: string) => void;
  onDetach: (documentId: string) => void;
  onDelete: (documentId: string) => void;
  onDismissError: () => void;
  onDismissWarning?: () => void;
}

export const DocumentManagerModal: React.FC<DocumentManagerModalProps> = ({
  visible,
  documents,
  attachedDocumentIds,
  referenceCounts,
  isImporting,
  error,
  warning,
  hasActiveConversation,
  theme,
  isTablet,
  onClose,
  onImport,
  onAttach,
  onDetach,
  onDelete,
  onDismissError,
  onDismissWarning,
}) => {
  const attachedSet = new Set(attachedDocumentIds);

  const confirmDelete = (doc: LocalDocument) => {
    const refs = referenceCounts[doc.id] ?? 0;
    if (refs > 0) {
      Alert.alert(
        'Document still attached',
        `"${doc.fileName}" is attached to ${refs} conversation${refs === 1 ? '' : 's'}. Detach it from all conversations before deleting.`,
        [{ text: 'OK', style: 'cancel' }],
      );
      return;
    }

    Alert.alert(
      'Delete document?',
      `Remove "${doc.fileName}" (${formatBytes(doc.fileSizeBytes)}) from local device storage?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDelete(doc.id) },
      ],
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            isTablet ? styles.cardTablet : styles.cardPhone,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: theme.textPrimary }]}>Local Documents</Text>
              <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                PDF, DOCX, TXT, MD, CSV, JSON • Stored 100% locally (extraction arrives in later Stage 8B-2 milestones)
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close local documents modal"
              style={[styles.closeBtn, { backgroundColor: theme.surfaceElevated }]}
            >
              <Text style={[styles.closeBtnText, { color: theme.textPrimary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={onImport}
              disabled={isImporting}
              accessibilityRole="button"
              accessibilityLabel="Import local documents"
              style={[
                styles.importBtn,
                {
                  backgroundColor: isImporting ? theme.surfaceElevated : theme.accent,
                },
              ]}
            >
              {isImporting ? (
                <View style={styles.importingRow}>
                  <ActivityIndicator size="small" color={theme.textPrimary} />
                  <Text style={[styles.importBtnText, { color: theme.textPrimary }]}>
                    Importing…
                  </Text>
                </View>
              ) : (
                <Text style={[styles.importBtnText, { color: theme.bg }]}>
                  + Import Document(s)
                </Text>
              )}
            </TouchableOpacity>
          </View>

          {error ? (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: theme.surfaceElevated, borderColor: theme.danger },
              ]}
            >
              <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              <View style={styles.errorActions}>
                <TouchableOpacity onPress={onImport} accessibilityRole="button">
                  <Text style={[styles.errorLink, { color: theme.accent }]}>Retry</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={onDismissError} accessibilityRole="button">
                  <Text style={[styles.errorLink, { color: theme.textMuted }]}>Dismiss</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {warning ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.warningBanner,
                { backgroundColor: theme.warningSoft, borderColor: theme.warning },
              ]}
            >
              <Text style={[styles.warningTitle, { color: theme.warning }]}>
                Cleanup warning (document import state preserved)
              </Text>
              <Text style={[styles.warningText, { color: theme.warning }]}>{warning}</Text>
              {onDismissWarning ? (
                <View style={styles.errorActions}>
                  <TouchableOpacity
                    onPress={onDismissWarning}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss cleanup warning"
                  >
                    <Text style={[styles.errorLink, { color: theme.textPrimary }]}>Dismiss</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : null}

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {documents.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={[styles.emptyTitle, { color: theme.textSecondary }]}>
                  No documents imported yet
                </Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                  Imported files are copied into app-managed offline storage and verified with SHA-256.
                </Text>
              </View>
            ) : (
              documents.map((doc) => {
                const isAttached = attachedSet.has(doc.id);
                const refCount = referenceCounts[doc.id] ?? 0;
                const formatLabel = SUPPORTED_DOCUMENT_FORMATS[doc.format]?.label ?? doc.format.toUpperCase();
                return (
                  <View
                    key={doc.id}
                    style={[
                      styles.docRow,
                      {
                        backgroundColor: theme.bg,
                        borderColor: isAttached ? theme.accent : theme.borderSubtle,
                      },
                    ]}
                  >
                    <View style={styles.docInfo}>
                      <View style={styles.docTitleRow}>
                        <View style={[styles.formatBadge, { backgroundColor: theme.accentSoft }]}>
                          <Text style={[styles.formatBadgeText, { color: theme.accent }]}>
                            {formatLabel}
                          </Text>
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[styles.docName, { color: theme.textPrimary }]}
                        >
                          {doc.fileName}
                        </Text>
                      </View>
                      <Text style={[styles.docMeta, { color: theme.textMuted }]}>
                        {formatBytes(doc.fileSizeBytes)} • SHA-256 {doc.sha256.slice(0, 8)}… •{' '}
                        {refCount} chat{refCount === 1 ? '' : 's'}
                      </Text>
                    </View>

                    <View style={styles.docActions}>
                      {hasActiveConversation ? (
                        <TouchableOpacity
                          onPress={() => (isAttached ? onDetach(doc.id) : onAttach(doc.id))}
                          accessibilityRole="button"
                          accessibilityLabel={
                            isAttached
                              ? `Detach ${doc.fileName} from conversation`
                              : `Attach ${doc.fileName} to conversation`
                          }
                          style={[
                            styles.pillBtn,
                            {
                              backgroundColor: isAttached ? theme.surfaceElevated : theme.accentSoft,
                              borderColor: isAttached ? theme.border : theme.accent,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.pillBtnText,
                              { color: isAttached ? theme.textSecondary : theme.accent },
                            ]}
                          >
                            {isAttached ? 'Detach' : 'Attach'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}

                      <TouchableOpacity
                        onPress={() => confirmDelete(doc)}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${doc.fileName}`}
                        style={[
                          styles.pillBtn,
                          {
                            backgroundColor: theme.surfaceElevated,
                            borderColor: refCount > 0 ? theme.borderSubtle : theme.danger,
                            opacity: refCount > 0 ? 0.6 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillBtnText,
                            { color: refCount > 0 ? theme.textMuted : theme.danger },
                          ]}
                        >
                          Delete
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxHeight: '84%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardTablet: {
    maxWidth: 640,
  },
  cardPhone: {
    maxWidth: 460,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 3,
    lineHeight: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  actionRow: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
  },
  importBtn: {
    minHeight: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  importingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  importBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  errorBanner: {
    marginHorizontal: 18,
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
  },
  errorActions: {
    flexDirection: 'row',
    gap: 16,
  },
  errorLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  warningBanner: {
    marginHorizontal: 18,
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
  },
  warningTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  warningText: {
    fontSize: 12,
    lineHeight: 17,
  },
  list: {
    marginTop: 8,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    gap: 10,
  },
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 320,
  },
  docRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  docInfo: {
    gap: 4,
  },
  docTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  formatBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  formatBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  docName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  docMeta: {
    fontSize: 11,
  },
  docActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  pillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  pillBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
