const mockLaunchImageLibrary = jest.fn();
const mockRnfs = {
  DocumentDirectoryPath: '/mock/docs',
  exists: jest.fn(),
  mkdir: jest.fn(),
  copyFile: jest.fn(),
  stat: jest.fn(),
  unlink: jest.fn(),
};

jest.mock(
  'react-native-image-picker',
  () => ({
    launchImageLibrary: (...args: unknown[]) => mockLaunchImageLibrary(...args),
  }),
);
jest.mock('react-native-fs', () => mockRnfs);

import fs from 'fs';
import path from 'path';
import {
  DocumentPickerAdapter,
  NativeDocumentPickerAdapter,
  pickImageAttachment,
  pickImageFromPhotoLibrary,
} from '../src/models/NativeModelTransfer';
import { MAX_IMAGE_FILE_BYTES } from '../src/models/VisionSupport';

describe('Image picker split: Photos vs Browse Files', () => {
  const createStubPicker = (overrides?: Partial<DocumentPickerAdapter>): DocumentPickerAdapter => ({
    pickGgufFile: jest.fn().mockResolvedValue(null),
    pickMmprojFile: jest.fn().mockResolvedValue(null),
    pickImageFile: jest.fn().mockResolvedValue(null),
    pickImageFromLibrary: jest.fn().mockResolvedValue(null),
    ...overrides,
  });

  describe('routing between Photos and Browse Files helpers', () => {
    it('Photos helper invokes pickImageFromLibrary and never pickImageFile', async () => {
      const picker = createStubPicker({
        pickImageFromLibrary: jest.fn().mockResolvedValue({
          localPath: '/app/attachments/1-photo.jpg',
          fileName: 'photo.jpg',
          sizeBytes: 24576,
        }),
      });

      const result = await pickImageFromPhotoLibrary(picker);

      expect(picker.pickImageFromLibrary).toHaveBeenCalledTimes(1);
      expect(picker.pickImageFile).not.toHaveBeenCalled();
      expect(result).not.toBeNull();
      expect(result?.kind).toBe('image');
      expect(result?.name).toBe('photo.jpg');
      expect(result?.localPath).toBe('/app/attachments/1-photo.jpg');
      expect(result?.mimeType).toBe('image/jpeg');
      expect(result?.sizeBytes).toBe(24576);
      expect(result && 'base64' in result).toBe(false);
    });

    it('Browse Files helper invokes pickImageFile and never pickImageFromLibrary', async () => {
      const picker = createStubPicker({
        pickImageFile: jest.fn().mockResolvedValue({
          localPath: '/app/attachments/2-diagram.png',
          fileName: 'diagram.png',
          sizeBytes: 81920,
        }),
      });

      const result = await pickImageAttachment(picker);

      expect(picker.pickImageFile).toHaveBeenCalledTimes(1);
      expect(picker.pickImageFromLibrary).not.toHaveBeenCalled();
      expect(result).not.toBeNull();
      expect(result?.kind).toBe('image');
      expect(result?.name).toBe('diagram.png');
      expect(result?.localPath).toBe('/app/attachments/2-diagram.png');
      expect(result?.mimeType).toBe('image/png');
      expect(result?.sizeBytes).toBe(81920);
      expect(result && 'base64' in result).toBe(false);
    });

    it('returns null without error when user cancels Photos or Browse Files', async () => {
      const picker = createStubPicker();

      await expect(pickImageFromPhotoLibrary(picker)).resolves.toBeNull();
      await expect(pickImageAttachment(picker)).resolves.toBeNull();
    });

    it('throws a clear error if pickImageFromLibrary is unavailable on the adapter', async () => {
      const picker: DocumentPickerAdapter = {
        pickGgufFile: jest.fn().mockResolvedValue(null),
      };

      await expect(pickImageFromPhotoLibrary(picker)).rejects.toThrow(
        /Photos gallery picker is not available/i,
      );
    });
  });

  describe('shared validation rules on both paths', () => {
    it.each([
      ['oversized JPEG', 'large.jpg', MAX_IMAGE_FILE_BYTES + 1, /exceeding the 15 MB mobile vision safety limit/i],
      ['WEBP image', 'photo.webp', 1024, /unsupported|allowed|jpg/i],
      ['HEIC image', 'photo.heic', 1024, /unsupported|allowed|jpg/i],
      ['PDF document', 'doc.pdf', 1024, /unsupported|allowed|jpg/i],
    ])('rejects %s on both Photos and Browse Files', async (_label, fileName, sizeBytes, errRe) => {
      const badFile = {
        localPath: `/app/attachments/${fileName}`,
        fileName,
        sizeBytes,
      };
      const picker = createStubPicker({
        pickImageFromLibrary: jest.fn().mockResolvedValue(badFile),
        pickImageFile: jest.fn().mockResolvedValue(badFile),
      });

      await expect(pickImageFromPhotoLibrary(picker)).rejects.toThrow(errRe);
      await expect(pickImageAttachment(picker)).rejects.toThrow(errRe);
    });

    it('accepts identical supported formats across both paths', async () => {
      const samples = [
        { fileName: 'a.jpg', mimeType: 'image/jpeg' },
        { fileName: 'b.jpeg', mimeType: 'image/jpeg' },
        { fileName: 'c.png', mimeType: 'image/png' },
        { fileName: 'd.bmp', mimeType: 'image/bmp' },
        { fileName: 'e.gif', mimeType: 'image/gif' },
      ];

      for (const sample of samples) {
        const file = {
          localPath: `/app/attachments/${sample.fileName}`,
          fileName: sample.fileName,
          sizeBytes: 4096,
        };
        const picker = createStubPicker({
          pickImageFromLibrary: jest.fn().mockResolvedValue(file),
          pickImageFile: jest.fn().mockResolvedValue(file),
        });

        const fromPhotos = await pickImageFromPhotoLibrary(picker);
        const fromFiles = await pickImageAttachment(picker);

        expect(fromPhotos?.mimeType).toBe(sample.mimeType);
        expect(fromFiles?.mimeType).toBe(sample.mimeType);
        expect(fromPhotos?.localPath).toBe(fromFiles?.localPath);
        expect(fromPhotos?.sizeBytes).toBe(fromFiles?.sizeBytes);
      }
    });
  });

  describe('NativeDocumentPickerAdapter.pickImageFromLibrary', () => {
    const launchImageLibraryMock = mockLaunchImageLibrary;
    const rnfsMock = mockRnfs;

    beforeEach(() => {
      launchImageLibraryMock.mockReset();
      rnfsMock.exists.mockReset().mockResolvedValue(true);
      rnfsMock.mkdir.mockReset().mockResolvedValue(undefined);
      rnfsMock.copyFile.mockReset().mockResolvedValue(undefined);
      rnfsMock.stat.mockReset().mockResolvedValue({ size: '12345' });
      rnfsMock.unlink.mockReset().mockResolvedValue(undefined);
    });

    it('launches native photo picker with compatible mode, single selection, and no base64', async () => {
      launchImageLibraryMock.mockResolvedValue({
        assets: [
          {
            uri: 'file:///tmp/IMG_1024.JPG',
            fileName: 'IMG_1024.JPG',
            type: 'image/jpeg',
          },
        ],
      });

      const adapter = new NativeDocumentPickerAdapter();
      const result = await adapter.pickImageFromLibrary();

      expect(launchImageLibraryMock).toHaveBeenCalledWith({
        mediaType: 'photo',
        selectionLimit: 1,
        includeBase64: false,
        assetRepresentationMode: 'compatible',
        restrictMimeTypes: ['image/jpeg', 'image/png', 'image/bmp', 'image/gif'],
      });
      expect(rnfsMock.copyFile).toHaveBeenCalledWith(
        '/tmp/IMG_1024.JPG',
        expect.stringContaining('/mock/docs/localmind_attachments/'),
      );
      expect(result).toMatchObject({
        fileName: 'IMG_1024.JPG',
        sizeBytes: 12345,
      });
      expect(result?.localPath).toContain('IMG_1024.JPG');
    });

    it('returns null silently on user cancellation', async () => {
      launchImageLibraryMock.mockResolvedValue({ didCancel: true });

      const adapter = new NativeDocumentPickerAdapter();
      await expect(adapter.pickImageFromLibrary()).resolves.toBeNull();
      expect(rnfsMock.copyFile).not.toHaveBeenCalled();
    });

    it('surfaces a helpful message on permission denial', async () => {
      launchImageLibraryMock.mockResolvedValue({
        errorCode: 'permission',
        errorMessage: 'denied',
      });

      const adapter = new NativeDocumentPickerAdapter();
      await expect(adapter.pickImageFromLibrary()).rejects.toThrow(
        /Photo library access was denied.*Browse Files/i,
      );
    });

    it('unlinks copied file if post-copy validation rejects an oversized photo', async () => {
      launchImageLibraryMock.mockResolvedValue({
        assets: [
          {
            uri: 'file:///tmp/huge.jpg',
            fileName: 'huge.jpg',
            type: 'image/jpeg',
          },
        ],
      });
      rnfsMock.stat.mockResolvedValue({ size: String(MAX_IMAGE_FILE_BYTES + 10) });

      const adapter = new NativeDocumentPickerAdapter();
      await expect(adapter.pickImageFromLibrary()).rejects.toThrow(/exceeding the 15 MB mobile vision safety limit/i);
      expect(rnfsMock.unlink).toHaveBeenCalledTimes(1);
    });
  });

  describe('UI wiring in ChatComposer and ChatScreen', () => {
    const readRepoFile = (relPath: string) =>
      fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');

    it('ChatComposer renders distinct Photos and Browse Files options with accessible labels', () => {
      const composer = readRepoFile('src/components/ChatComposer.tsx');
      expect(composer).toContain('onPickFromPhotos?: () => void;');
      expect(composer).toContain('onPickFromFiles?: () => void;');
      expect(composer).toContain('Photos — open native photo gallery');
      expect(composer).toContain('Browse Files — open Files document picker');
      expect(composer).toContain('🖼 Photos');
      expect(composer).toContain('📁 Browse Files');
      expect(composer).not.toContain('Photo / Library');
      expect(composer).toContain('onRemoveAttachment');
    });

    it('ChatScreen wires separate handlers for Photos and Browse Files', () => {
      const screen = readRepoFile('src/screens/ChatScreen.tsx');
      expect(screen).toContain('pickImageFromPhotoLibrary');
      expect(screen).toContain('pickImageAttachment');
      expect(screen).toContain('handlePickFromPhotos');
      expect(screen).toContain('handlePickFromFiles');
      expect(screen).toContain('onPickFromPhotos={handlePickFromPhotos}');
      expect(screen).toContain('onPickFromFiles={handlePickFromFiles}');
      expect(screen).toContain('onRemoveAttachment={removePendingAttachment}');
    });

    it('iOS Info.plist declares a privacy-scoped NSPhotoLibraryUsageDescription', () => {
      const plist = readRepoFile('ios/LocalMindAI/Info.plist');
      expect(plist).toContain('<key>NSPhotoLibraryUsageDescription</key>');
      expect(plist).toContain('100% locally');
    });
  });
});
