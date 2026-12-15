'use client';

import { createAssetUploadsAction } from '@/lib/actions/create-asset-upload';
import { unwrapActionResult } from '@/lib/types/action-result';
import { type ImageUploadInput, type UploadImage, uploadImages } from './image-upload.ts';

async function signImages(images: UploadImage[]) {
  const result = await createAssetUploadsAction(
    images.map(image => ({
      scope: image.scope,
      entityId: image.uploadEntityId,
      imageId: image.imageId,
      size: image.blob.size,
      width: image.width,
      height: image.height,
      blur: image.blur,
    })),
  ).catch(() => {
    throw new Error('Failed to prepare upload');
  });
  return unwrapActionResult(result, 'Failed to prepare upload') ?? [];
}

export const uploadStagedEditorImages = (input: ImageUploadInput) =>
  uploadImages(input, signImages);

export const uploadStagedEditorImage = (image: UploadImage) =>
  uploadStagedEditorImages({ images: [image] });
