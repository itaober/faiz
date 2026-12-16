import type { IAssetUpload } from '../../lib/actions/create-asset-upload.ts';
import { ASSET_UPLOAD_BATCH_SIZE, UPLOAD_URL_TTL_SECONDS } from '../../lib/constants/image.ts';
import type { StagedEditorImage } from '../../lib/utils/editor-image.ts';

export type UploadImage = Omit<StagedEditorImage, 'alt'>;
type SignImages = (images: UploadImage[]) => Promise<IAssetUpload[]>;

export interface ImageUploadInput {
  content?: string;
  images: UploadImage[];
  uploaded?: Map<string, Blob>;
  beforeUpload?: () => Promise<void>;
  onProgress?: (completed: number, total: number) => void;
}

const IDLE_TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS = 3;
const CONCURRENCY = 3;

function putImage(upload: IAssetUpload, blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watchProgress = () => {
      clearTimeout(timer);
      timer = setTimeout(() => request.abort(), IDLE_TIMEOUT_MS);
    };
    const finish = (status: number) => {
      clearTimeout(timer);
      resolve(status);
    };
    try {
      let loaded = 0;
      request.upload.onprogress = event => {
        if (event.loaded > loaded) watchProgress();
        loaded = event.loaded;
      };
      request.onload = () => finish(request.status);
      request.onerror = request.onabort = () => finish(0);
      request.open('PUT', upload.uploadUrl);
      for (const [header, value] of Object.entries(upload.headers)) {
        request.setRequestHeader(header, value);
      }
      watchProgress();
      request.send(blob);
    } catch {
      clearTimeout(timer);
      reject(new Error('Could not start image upload'));
    }
  });
}

async function signBatch(images: UploadImage[], sign: SignImages) {
  const refreshAt = Date.now() + (UPLOAD_URL_TTL_SECONDS - 30) * 1000;
  const uploads = await sign(images);
  if (
    uploads.length !== images.length ||
    images.some((image, i) => uploads[i]?.key !== image.key)
  ) {
    throw new Error('Upload failed: unexpected image key');
  }
  return uploads.map(upload => ({ upload, refreshAt }));
}

async function putWithRetry(
  image: UploadImage,
  signed: { upload: IAssetUpload; refreshAt: number },
  sign: SignImages,
) {
  for (let attempt = 1; ; attempt++) {
    if (Date.now() >= signed.refreshAt) [signed] = await signBatch([image], sign);
    const status = await putImage(signed.upload, image.blob);
    if (status >= 200 && status < 300) return;
    const temporary = status === 0 || status === 408 || status === 429 || status >= 500;
    if (!temporary || attempt === MAX_ATTEMPTS) {
      throw new Error(
        status ? `Upload failed (${status})` : 'Image upload stalled or the connection was lost',
      );
    }
    await new Promise(resolve => setTimeout(resolve, 500 * 2 ** (attempt - 1)));
  }
}

export async function uploadImages(
  { content, images, uploaded = new Map(), beforeUpload, onProgress }: ImageUploadInput,
  sign: SignImages,
) {
  const referenced = new Map<string, UploadImage>();
  for (const image of images) {
    if (content === undefined || content.includes(image.key)) referenced.set(image.key, image);
  }
  const total = referenced.size;
  if (!total) return;
  const pending = [...referenced.values()].filter(image => uploaded.get(image.key) !== image.blob);
  if (pending.length && beforeUpload) await beforeUpload();
  let completed = total - pending.length;
  onProgress?.(completed, total);

  for (let start = 0; start < pending.length; start += ASSET_UPLOAD_BATCH_SIZE) {
    const batch = pending.slice(start, start + ASSET_UPLOAD_BATCH_SIZE);
    const signed = await signBatch(batch, sign);
    let stopped = false;
    let next = 0;
    const worker = async () => {
      while (!stopped && next < batch.length) {
        const index = next++;
        const image = batch[index];
        // A replacement may reach storage even if its response is lost.
        uploaded.delete(image.key);
        try {
          await putWithRetry(image, signed[index], sign);
          uploaded.set(image.key, image.blob);
          completed++;
          onProgress?.(completed, total);
        } catch (error) {
          stopped = true;
          throw error;
        }
      }
    };
    const workers = Array.from({ length: Math.min(CONCURRENCY, batch.length) }, worker);
    const results = await Promise.allSettled(workers);
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
