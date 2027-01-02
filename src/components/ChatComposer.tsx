import React, { useState } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatBytes, ThemePalette } from '../theme/tokens';
import { ImageAttachment, LocalDocument } from '../types';

export type AttachmentKind = 'image' | 'document' | 'audio' | 'video';

export interface ComposerAttachmentDraft {
  id: string;
  kind: AttachmentKind;
  name: string;
  sizeBytes?: number;
  uri: string;
}

export interface ChatComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  isGenerating: boolean;
  hasLoadedModel: boolean;
  visionReady?: boolean;
  hasProjector?: boolean;
  editingMessageId: string | null;
  onCancelEdit: () => void;
  attachments?: ImageAttachment[];
  onPickFromPhotos?: () => void;
  onPickFromFiles?: () => void;
  onPickImage?: () => void;
  onRemoveAttachment?: (id: string) => void;
  attachedDocuments?: LocalDocument[];
  onOpenDocuments?: () => void;
  onDetachDocument?: (documentId: string) => void;
  theme: ThemePalette;
  maxWidth: number;
  horizontalPadding?: number;
}

const PLANNED_MODALITIES: Array<{
  kind: Exclude<AttachmentKind, 'image'>;
  label: string;
  stage: string;
  detail: string;
}> = [
  { kind: 'audio', label: 'Audio / Mic', stage: 'Stage 8C', detail: 'Local ASR transcription' },
  { kind: 'video', label: 'Video', stage: 'Stage 8D', detail: 'Local frame extraction' },
];

function toDisplayImageUri(localPath: string): string {
  if (localPath.startsWith('file://') || localPath.startsWith('content://')) {
    return localPath;
  }
  return `file://${localPath}`;
}

/**
 * Mobile-first chat composer.
 * Stage 8B-1: Full local image attachment selection via photo library / file picker
 * with thumbnail preview, size, remove action, and honest single-image limit.
 * Document (Stage 8B-2), Audio (Stage 8C), and Video (Stage 8D) remain clearly labeled as planned.
 */
export const ChatComposer: React.FC<ChatComposerProps> = ({
  value,
  onChangeText,
  onSend,
  onStop,
  isGenerating,
  hasLoadedModel,
  visionReady = false,
  hasProjector = false,
  editingMessageId,
  onCancelEdit,
  attachments = [],
  onPickFromPhotos,
  onPickFromFiles,
  onPickImage,
  onRemoveAttachment,
  attachedDocuments = [],
  onOpenDocuments,
  onDetachDocument,
  theme,
  maxWidth,
  horizontalPadding = 16,
}) => {
  const [trayOpen, setTrayOpen] = useState(false);
  const canSend = (value.trim().length > 0 || attachments.length > 0) && !isGenerating;
  const imageBadgeLabel = visionReady ? 'Active' : hasProjector ? 'mmproj ready' : 'Needs mmproj';
  const imageDetailLabel = hasProjector
    ? 'Up to 1 local image (JPG/JPEG/PNG/BMP/GIF, max 15 MB)'
    : 'Attach a matching mmproj GGUF in Model Library';

  return (
    <View
      style={[
        styles.outer,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
          paddingHorizontal: horizontalPadding,
        },
      ]}
    >
      <View style={[styles.inner, { maxWidth }]}>
        {editingMessageId && (
          <View
            style={[
              styles.editBanner,
              { backgroundColor: theme.accentSoft, borderColor: theme.accent },
            ]}
          >
            <Text style={[styles.editBannerText, { color: theme.textPrimary }]}>
              Editing previous message — sending will regenerate the reply
            </Text>
            <TouchableOpacity onPress={onCancelEdit}>
              <Text style={[styles.cancelEditText, { color: theme.accent }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {attachments.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.previewStrip}
            contentContainerStyle={styles.previewContent}
          >
            {attachments.map((att) => (
              <View
                key={att.id}
                style={[
                  styles.attachmentChip,
                  { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                ]}
              >
                <Image
                  source={{ uri: toDisplayImageUri(att.localPath) }}
                  style={[styles.thumbnail, { backgroundColor: theme.bg }]}
                  accessibilityLabel={`Preview of ${att.name}`}
                />
                <View style={styles.attachmentMeta}>
                  <Text style={[styles.attachmentKind, { color: theme.accent }]}>
                    IMAGE
                  </Text>
                  <Text
                    style={[styles.attachmentName, { color: theme.textPrimary }]}
                    numberOfLines={1}
                  >
                    {att.name}
                  </Text>
                  <Text style={[styles.attachmentSize, { color: theme.textMuted }]}>
                    {formatBytes(att.sizeBytes)}
                  </Text>
                </View>
                {onRemoveAttachment && (
                  <TouchableOpacity
                    onPress={() => onRemoveAttachment(att.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove attachment ${att.name}`}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.removeBtn}
                  >
                    <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 12 }}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </ScrollView>
        )}

        {attachedDocuments.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.previewStrip}
            contentContainerStyle={styles.previewContent}
          >
            {attachedDocuments.map((doc) => (
              <View
                key={doc.id}
                style={[
                  styles.attachmentChip,
                  { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                ]}
              >
                <View style={styles.attachmentMeta}>
                  <Text style={[styles.attachmentKind, { color: theme.accent }]}>
                    {doc.format.toUpperCase()} • STORED
                  </Text>
                  <Text
                    style={[styles.attachmentName, { color: theme.textPrimary }]}
                    numberOfLines={1}
                  >
                    {doc.fileName}
                  </Text>
                  <Text style={[styles.attachmentSize, { color: theme.textMuted }]}>
                    {formatBytes(doc.fileSizeBytes)}
                  </Text>
                </View>
                {onDetachDocument && (
                  <TouchableOpacity
                    onPress={() => onDetachDocument(doc.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Detach document ${doc.fileName}`}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.removeBtn}
                  >
                    <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 12 }}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </ScrollView>
        )}

        {trayOpen && (
          <View
            style={[
              styles.tray,
              { backgroundColor: theme.bg, borderColor: theme.border },
            ]}
          >
            <View style={styles.trayHeader}>
              <Text style={[styles.trayTitle, { color: theme.textPrimary }]}>
                Local Attachments (100% On-Device)
              </Text>
              <Text style={[styles.traySub, { color: theme.textMuted }]}>
                Images stay local — no cloud uploads or external vision APIs
              </Text>
            </View>
            <View style={styles.trayGrid}>
              <TouchableOpacity
                onPress={() => {
                  setTrayOpen(false);
                  (onPickFromPhotos ?? onPickImage)?.();
                }}
                disabled={!onPickFromPhotos && !onPickImage}
                accessibilityRole="button"
                accessibilityLabel="Photos — open native photo gallery"
                style={[
                  styles.trayItem,
                  styles.trayItemActive,
                  {
                    backgroundColor: theme.surface,
                    borderColor: hasProjector ? theme.accent : theme.border,
                  },
                ]}
              >
                <View style={styles.trayItemTop}>
                  <Text style={[styles.trayItemLabel, { color: theme.textPrimary }]}>
                    🖼 Photos
                  </Text>
                  <View
                    style={[
                      styles.stageBadge,
                      {
                        backgroundColor: hasProjector ? theme.accentSoft : theme.surfaceElevated,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stageBadgeText,
                        { color: hasProjector ? theme.accent : theme.textMuted },
                      ]}
                    >
                      {imageBadgeLabel}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.trayItemDetail, { color: theme.textMuted }]}>
                  {hasProjector ? 'Open gallery (JPG/PNG/BMP/GIF, max 15 MB)' : imageDetailLabel}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setTrayOpen(false);
                  (onPickFromFiles ?? onPickImage)?.();
                }}
                disabled={!onPickFromFiles && !onPickImage}
                accessibilityRole="button"
                accessibilityLabel="Browse Files — open Files document picker"
                style={[
                  styles.trayItem,
                  styles.trayItemActive,
                  {
                    backgroundColor: theme.surface,
                    borderColor: hasProjector ? theme.accent : theme.border,
                  },
                ]}
              >
                <View style={styles.trayItemTop}>
                  <Text style={[styles.trayItemLabel, { color: theme.textPrimary }]}>
                    📁 Browse Files
                  </Text>
                  <View
                    style={[
                      styles.stageBadge,
                      {
                        backgroundColor: hasProjector ? theme.accentSoft : theme.surfaceElevated,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stageBadgeText,
                        { color: hasProjector ? theme.accent : theme.textMuted },
                      ]}
                    >
                      {imageBadgeLabel}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.trayItemDetail, { color: theme.textMuted }]}>
                  {hasProjector ? 'Open Files (JPG/PNG/BMP/GIF, max 15 MB)' : imageDetailLabel}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setTrayOpen(false);
                  onOpenDocuments?.();
                }}
                disabled={!onOpenDocuments}
                accessibilityRole="button"
                accessibilityLabel="Documents — manage and attach local files"
                style={[
                  styles.trayItem,
                  styles.trayItemActive,
                  {
                    backgroundColor: theme.surface,
                    borderColor: attachedDocuments.length > 0 ? theme.accent : theme.border,
                  },
                ]}
              >
                <View style={styles.trayItemTop}>
                  <Text style={[styles.trayItemLabel, { color: theme.textPrimary }]}>
                    📄 Documents
                  </Text>
                  <View
                    style={[
                      styles.stageBadge,
                      {
                        backgroundColor:
                          attachedDocuments.length > 0 ? theme.accentSoft : theme.surfaceElevated,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stageBadgeText,
                        { color: attachedDocuments.length > 0 ? theme.accent : theme.textMuted },
                      ]}
                    >
                      {attachedDocuments.length > 0
                        ? `${attachedDocuments.length} attached`
                        : 'Files only'}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.trayItemDetail, { color: theme.textMuted }]}>
                  PDF, DOCX, TXT, MD, CSV, JSON (local storage)
                </Text>
              </TouchableOpacity>

              {PLANNED_MODALITIES.map((item) => (
                <View
                  key={item.kind}
                  style={[
                    styles.trayItem,
                    { backgroundColor: theme.surface, borderColor: theme.borderSubtle, opacity: 0.72 },
                  ]}
                >
                  <View style={styles.trayItemTop}>
                    <Text style={[styles.trayItemLabel, { color: theme.textSecondary }]}>
                      {item.label}
                    </Text>
                    <View style={[styles.stageBadge, { backgroundColor: theme.surfaceElevated }]}>
                      <Text style={[styles.stageBadgeText, { color: theme.textMuted }]}>
                        {item.stage}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.trayItemDetail, { color: theme.textMuted }]}>
                    {item.detail}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <View
          style={[
            styles.inputShell,
            { backgroundColor: theme.bg, borderColor: theme.border },
          ]}
        >
          <TouchableOpacity
            onPress={() => setTrayOpen((prev) => !prev)}
            accessibilityLabel="Toggle multimodal attachment tray"
            style={[
              styles.attachBtn,
              {
                backgroundColor: trayOpen ? theme.accentSoft : theme.surfaceElevated,
                borderColor: trayOpen ? theme.accent : theme.borderSubtle,
              },
            ]}
          >
            <Text
              style={[
                styles.attachBtnText,
                { color: trayOpen ? theme.accent : theme.textSecondary },
              ]}
            >
              {trayOpen ? '✕' : '+'}
            </Text>
          </TouchableOpacity>

          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={
              editingMessageId
                ? 'Edit message and regenerate...'
                : attachments.length > 0
                  ? 'Ask a question about this image...'
                  : hasLoadedModel
                    ? 'Message LocalMind AI (100% offline)...'
                    : 'Load a local GGUF model to chat...'
            }
            placeholderTextColor={theme.textMuted}
            multiline
            maxLength={32000}
            style={[styles.input, { color: theme.textPrimary }]}
          />

          {isGenerating ? (
            <TouchableOpacity
              onPress={onStop}
              accessibilityLabel="Stop generation"
              style={[styles.actionBtn, { backgroundColor: theme.danger }]}
            >
              <Text style={styles.stopText}>Stop</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={onSend}
              disabled={!canSend}
              accessibilityLabel={editingMessageId ? 'Update message' : 'Send message'}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: canSend ? theme.accent : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={[
                  styles.sendText,
                  { color: canSend ? theme.accentText : theme.textMuted },
                ]}
              >
                {editingMessageId ? 'Update' : 'Send'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 12,
    alignItems: 'center',
    flexShrink: 0,
  },
  inner: {
    width: '100%',
  },
  editBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
    gap: 8,
  },
  editBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  cancelEditText: {
    fontSize: 12,
    fontWeight: '700',
  },
  previewStrip: {
    marginBottom: 8,
  },
  previewContent: {
    gap: 8,
  },
  attachmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 6,
    maxWidth: 260,
    gap: 9,
  },
  thumbnail: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  attachmentMeta: {
    flex: 1,
  },
  attachmentKind: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  attachmentName: {
    fontSize: 12,
    fontWeight: '600',
  },
  attachmentSize: {
    fontSize: 10,
  },
  removeBtn: {
    padding: 4,
  },
  tray: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  trayHeader: {
    marginBottom: 10,
  },
  trayTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  traySub: {
    fontSize: 11,
    marginTop: 2,
  },
  trayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  trayItem: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    padding: 9,
  },
  trayItemActive: {
    opacity: 1,
  },
  trayItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  trayItemLabel: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  stageBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  stageBadgeText: {
    fontSize: 9,
    fontWeight: '700',
  },
  trayItemDetail: {
    fontSize: 10,
    marginTop: 4,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
  },
  attachBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  attachBtnText: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
  },
  input: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    minHeight: 38,
    maxHeight: 132,
    paddingHorizontal: 6,
    paddingVertical: 8,
    textAlignVertical: 'top',
  },
  actionBtn: {
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 9,
    marginBottom: 1,
    minWidth: 64,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: {
    fontWeight: '700',
    fontSize: 13,
  },
  stopText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
