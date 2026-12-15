'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { uploadStagedEditorImage } from '@/components/editing/upload-staged-editor-images';
import { resolveAssetSrc } from '@/lib/assets';
import { isHeifImage, isSupportedImageFile, MAX_SOURCE_IMAGE_SIZE } from '@/lib/constants/image';
import { buildAssetKey, coverImageId, generateEditorImageId } from '@/lib/utils/editor-image';
import { type CompressedImage, compressImage } from '@/lib/utils/image';

interface PendingCover {
  file: File;
  uploadId: string;
  getImage: () => Promise<CompressedImage>;
}

export function useCoverImage(initialCoverUrl: string) {
  const [previewUrl, setPreviewUrl] = useState('');
  const [pending, setPending] = useState<PendingCover | null>(null);
  const coverPreviewSrc = previewUrl || (initialCoverUrl && resolveAssetSrc(initialCoverUrl));
  const hasCover = !!(coverPreviewSrc.trim() || pending);

  const isProcessingCover = !!pending && isHeifImage(pending.file) && !previewUrl;

  useEffect(() => {
    if (isProcessingCover) {
      const id = toast.loading('Processing image…');
      return () => {
        toast.dismiss(id);
      };
    }
  }, [isProcessingCover]);

  useEffect(() => {
    if (!pending) {
      return;
    }
    let active = true;
    let url: string | undefined;
    const preview = async () => {
      const blob = isHeifImage(pending.file) ? (await pending.getImage()).blob : pending.file;
      if (active) {
        url = URL.createObjectURL(blob);
        setPreviewUrl(url);
      }
    };
    preview().catch(error => {
      if (active) {
        toast.error(error instanceof Error ? error.message : 'Failed to process image');
        setPending(null);
      }
    });
    return () => {
      active = false;
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [pending]);

  const clearPendingCover = useCallback(() => {
    setPreviewUrl('');
    setPending(null);
  }, []);

  const stageCoverFile = useCallback((file: File) => {
    if (!isSupportedImageFile(file)) {
      toast.error(`Unsupported format: ${file.name}`);
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_SIZE) {
      toast.error(`File too large (max ${MAX_SOURCE_IMAGE_SIZE / 1024 / 1024}MB): ${file.name}`);
      return;
    }
    setPreviewUrl('');
    let image: Promise<CompressedImage> | undefined;
    setPending({
      file,
      uploadId: generateEditorImageId(),
      getImage: isHeifImage(file)
        ? () => (image ??= compressImage(file))
        : () => compressImage(file),
    });
  }, []);

  const uploadId = pending?.uploadId ?? '';
  const coverKey = useCallback(
    (entityId: string, name: string) =>
      buildAssetKey({ entityId, imageId: coverImageId(name, uploadId), scope: 'records' }),
    [uploadId],
  );

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find(
        item => item.type.startsWith('image/') || isHeifImage(item),
      );
      if (file) {
        event.preventDefault();
        stageCoverFile(file);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [stageCoverFile]);

  const uploadCover = useCallback(
    async (entityId: string, name: string): Promise<string> => {
      if (!pending) {
        return initialCoverUrl;
      }
      const imageId = coverImageId(name, pending.uploadId);
      const key = buildAssetKey({ entityId, imageId, scope: 'records' });
      await uploadStagedEditorImage({
        ...(await pending.getImage()),
        imageId,
        key,
        scope: 'records',
        uploadEntityId: entityId,
      });
      return key;
    },
    [initialCoverUrl, pending],
  );

  return {
    coverPreviewSrc,
    hasCover,
    isProcessingCover,
    pendingFile: pending?.file,
    stageCoverFile,
    clearPendingCover,
    coverKey,
    uploadCover,
  };
}
