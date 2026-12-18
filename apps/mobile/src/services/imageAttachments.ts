import type { ChatEngine, ImageAttachment } from '@raven/contracts';

export const DEFAULT_IMAGE_MAX_SIDE = 1024;
export const DEFAULT_IMAGE_MAX_BYTES = 512 * 1024;

export interface ManipulatedImageResult {
  uri: string;
  width: number;
  height: number;
  base64?: string;
}

export type ManipulateAction =
  | { resize: { width?: number; height?: number } };

export type ManipulateSaveFormat = 'jpeg' | 'png' | 'webp';

export interface ManipulateSaveOptions {
  compress?: number;
  format?: ManipulateSaveFormat;
  base64?: boolean;
}

export type ImageManipulatorFn = (
  uri: string,
  actions?: ManipulateAction[],
  saveOptions?: ManipulateSaveOptions
) => Promise<ManipulatedImageResult>;

export type OcrRecognizeFn = (uri: string) => Promise<string>;

export interface PrepareImageOptions {
  maxSide?: number;
  maxBytes?: number;
}

export interface ResolvedImageContext {
  imagesToSend?: ImageAttachment[];
  ocrContextBlock?: string;
  ocrNotice?: string;
  errorMessage?: string;
}

export function estimateBase64DecodedBytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  if (!clean.length) return 0;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

async function defaultImageManipulator(
  uri: string,
  actions: ManipulateAction[] = [],
  saveOptions: ManipulateSaveOptions = {}
): Promise<ManipulatedImageResult> {
  const ImageManipulator = await import('expo-image-manipulator');
  const format =
    saveOptions.format === 'png'
      ? ImageManipulator.SaveFormat.PNG
      : saveOptions.format === 'webp'
        ? ImageManipulator.SaveFormat.WEBP
        : ImageManipulator.SaveFormat.JPEG;
  return ImageManipulator.manipulateAsync(uri, actions, {
    compress: saveOptions.compress,
    base64: saveOptions.base64,
    format,
  });
}

export async function defaultOcrRecognize(uri: string): Promise<string> {
  const { NativeModules, TurboModuleRegistry } = await import('react-native');
  const mod = (TurboModuleRegistry?.get?.('RavenOcrModule') ?? NativeModules?.RavenOcrModule) as
    | { recognizeText?: (imageUri: string) => Promise<string> }
    | undefined;
  if (!mod?.recognizeText) {
    throw new Error('On-device OCR native module is unavailable in this build.');
  }
  return mod.recognizeText(uri);
}

function buildResizeActions(
  width: number | undefined,
  height: number | undefined,
  maxSide: number
): ManipulateAction[] {
  if (width && height) {
    if (width <= maxSide && height <= maxSide) {
      return [];
    }
    return width >= height
      ? [{ resize: { width: maxSide } }]
      : [{ resize: { height: maxSide } }];
  }
  // When source dimensions are unknown, constrain width first; caller checks returned dims.
  return [{ resize: { width: maxSide } }];
}

export async function prepareResizedImageAttachment(
  input: { uri: string; width?: number; height?: number },
  manipulator: ImageManipulatorFn = defaultImageManipulator,
  options: PrepareImageOptions = {}
): Promise<ImageAttachment> {
  const maxSide = options.maxSide ?? DEFAULT_IMAGE_MAX_SIDE;
  const maxBytes = options.maxBytes ?? DEFAULT_IMAGE_MAX_BYTES;
  const qualities = [0.82, 0.65, 0.48, 0.32];

  let targetMaxSide = maxSide;
  let lastResult: ManipulatedImageResult | null = null;

  for (let scalePass = 0; scalePass < 3; scalePass += 1) {
    let knownWidth = input.width;
    let knownHeight = input.height;

    for (const compress of qualities) {
      let actions = buildResizeActions(knownWidth, knownHeight, targetMaxSide);
      let res = await manipulator(input.uri, actions, {
        compress,
        format: 'jpeg',
        base64: true,
      });

      // If height or width still exceeded targetMaxSide (e.g. unknown aspect ratio), re-clamp.
      if (res.width > targetMaxSide || res.height > targetMaxSide) {
        knownWidth = res.width;
        knownHeight = res.height;
        actions = buildResizeActions(knownWidth, knownHeight, targetMaxSide);
        res = await manipulator(res.uri || input.uri, actions, {
          compress,
          format: 'jpeg',
          base64: true,
        });
      }

      lastResult = res;
      const byteSize = res.base64 ? estimateBase64DecodedBytes(res.base64) : 0;
      if (byteSize <= maxBytes) {
        return {
          uri: res.uri,
          mimeType: 'image/jpeg',
          width: res.width,
          height: res.height,
          ...(res.base64 ? { base64: res.base64 } : {}),
        };
      }
    }

    targetMaxSide = Math.max(256, Math.floor(targetMaxSide * 0.72));
  }

  return {
    uri: lastResult?.uri ?? input.uri,
    mimeType: 'image/jpeg',
    width: lastResult?.width ?? input.width,
    height: lastResult?.height ?? input.height,
    ...(lastResult?.base64 ? { base64: lastResult.base64 } : {}),
  };
}

export async function resolveImageAttachmentContext(params: {
  images: ImageAttachment[];
  engine: Pick<ChatEngine, 'capabilities'>;
  ocrRecognize?: OcrRecognizeFn;
  modelLabel?: string;
}): Promise<ResolvedImageContext> {
  const { images, engine, modelLabel } = params;
  if (!images || images.length === 0) {
    return {};
  }

  if (engine.capabilities.vision) {
    return {
      imagesToSend: images,
    };
  }

  const recognize = params.ocrRecognize ?? defaultOcrRecognize;
  const extractedParts: string[] = [];
  let ocrErrorDetail: string | null = null;

  for (let i = 0; i < images.length; i += 1) {
    try {
      const text = (await recognize(images[i].uri)).trim();
      if (text.length > 0) {
        const prefix = images.length > 1 ? `[Image ${i + 1}] ` : '';
        extractedParts.push(`${prefix}${text}`);
      }
    } catch (err) {
      ocrErrorDetail = err instanceof Error ? err.message : String(err);
    }
  }

  const activeName = modelLabel ? `"${modelLabel}"` : 'This model';

  if (extractedParts.length === 0) {
    return {
      ocrNotice: ocrErrorDetail
        ? `${activeName} cannot process images directly & on-device OCR failed (${ocrErrorDetail}) — sent without image. Try a vision-capable model (e.g. Gemini or a local VLM with mmproj).`
        : `${activeName} cannot process images directly and no readable text was found — sent without image. Try a vision-capable model (e.g. Gemini or a local VLM with mmproj).`,
      errorMessage: ocrErrorDetail
        ? `${activeName} lacks vision support and OCR could not run — switch to a vision model for image understanding.`
        : `${activeName} cannot process images (no text found for OCR) — try a vision-capable model.`,
    };
  }

  return {
    ocrContextBlock:
      `Image OCR text (extracted on-device; verify numbers and names):\n${extractedParts.join('\n\n')}`,
    ocrNotice:
      images.length > 1
        ? `${activeName} lacks vision support — extracted text via on-device OCR from ${extractedParts.length}/${images.length} images.`
        : `${activeName} lacks vision support — extracted text via on-device OCR.`,
  };
}
