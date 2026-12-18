import {
  DEFAULT_IMAGE_MAX_BYTES,
  DEFAULT_IMAGE_MAX_SIDE,
  prepareResizedImageAttachment,
  resolveImageAttachmentContext,
  type ImageManipulatorFn,
} from '../imageAttachments';

describe('imageAttachments & OCR logic (Tests 20–23)', () => {
  it('20. passes images directly in imagesToSend without calling OCR when capabilities.vision = true', async () => {
    const ocrRecognize = jest.fn(async () => 'should not be called');
    const sampleImage = {
      uri: 'file:///tmp/photo.jpg',
      mimeType: 'image/jpeg' as const,
      width: 800,
      height: 600,
      base64: 'YWJj',
    };

    const resolved = await resolveImageAttachmentContext({
      images: [sampleImage],
      engine: { capabilities: { vision: true, tools: false, maxCtx: 4096 } },
      ocrRecognize,
    });

    expect(ocrRecognize).not.toHaveBeenCalled();
    expect(resolved.imagesToSend).toEqual([sampleImage]);
    expect(resolved.ocrNotice).toBeUndefined();
    expect(resolved.ocrContextBlock).toBeUndefined();
  });

  it('21. calls OCR, injects extracted text, and sets ocrNotice when capabilities.vision = false', async () => {
    const ocrRecognize = jest.fn(async () => 'Invoice #4082\nTotal: $94.50');
    const resolved = await resolveImageAttachmentContext({
      images: [
        {
          uri: 'file:///tmp/receipt.jpg',
          mimeType: 'image/jpeg',
          width: 640,
          height: 480,
        },
      ],
      engine: { capabilities: { vision: false, tools: false, maxCtx: 2048 } },
      ocrRecognize,
    });

    expect(ocrRecognize).toHaveBeenCalledTimes(1);
    expect(ocrRecognize).toHaveBeenCalledWith('file:///tmp/receipt.jpg');
    expect(resolved.imagesToSend).toBeUndefined();
    expect(resolved.ocrContextBlock).toContain('Invoice #4082');
    expect(resolved.ocrNotice).toMatch(/OCR/i);
  });

  it('22. handles empty OCR output and throwing OCR gracefully without blocking message send', async () => {
    const emptyOcr = jest.fn(async () => '   \n  ');
    const emptyRes = await resolveImageAttachmentContext({
      images: [{ uri: 'file:///tmp/blank.jpg', mimeType: 'image/jpeg' }],
      engine: { capabilities: { vision: false, tools: false, maxCtx: 2048 } },
      ocrRecognize: emptyOcr,
    });
    expect(emptyRes.imagesToSend).toBeUndefined();
    expect(emptyRes.ocrNotice).toMatch(/cannot process images|sent without image/i);
    expect(emptyRes.errorMessage).toMatch(/cannot process images/i);

    const throwingOcr = jest.fn(async () => {
      throw new Error('ML Kit native failure');
    });
    const errRes = await resolveImageAttachmentContext({
      images: [{ uri: 'file:///tmp/broken.jpg', mimeType: 'image/jpeg' }],
      engine: { capabilities: { vision: false, tools: false, maxCtx: 2048 } },
      ocrRecognize: throwingOcr,
      modelLabel: 'Qwen3.5-0.8B',
    });
    expect(errRes.imagesToSend).toBeUndefined();
    expect(errRes.ocrNotice).toMatch(/Qwen3\.5-0\.8B.*vision-capable model/i);
    expect(errRes.errorMessage).toMatch(/lacks vision support/i);
  });

  it('23. resizes image so max side <= 1024px and encoded base64 decoded size <= configured ceiling', async () => {
    const fakeManipulator: ImageManipulatorFn = jest.fn(async (_uri, actions = [], saveOptions = {}) => {
      const resizeWidth = actions[0]?.resize.width;
      const resizeHeight = actions[0]?.resize.height;
      const compress = saveOptions.compress ?? 0.8;
      // Scale 4000x3000 proportionally
      let outW = 4000;
      let outH = 3000;
      if (resizeWidth) {
        outH = Math.round((outH * resizeWidth) / outW);
        outW = resizeWidth;
      } else if (resizeHeight) {
        outW = Math.round((outW * resizeHeight) / outH);
        outH = resizeHeight;
      }
      // Make high quality exceed a tiny test ceiling, lower quality fit beneath it
      const simulatedBytes = compress > 0.7 ? 80_000 : 20_000;
      const base64Len = Math.ceil((simulatedBytes * 4) / 3);
      return {
        uri: 'file:///tmp/resized.jpg',
        width: outW,
        height: outH,
        base64: 'A'.repeat(base64Len),
      };
    });

    const ceiling = 32 * 1024;
    const attachment = await prepareResizedImageAttachment(
      { uri: 'file:///tmp/raw_4k.jpg', width: 4000, height: 3000 },
      fakeManipulator,
      { maxSide: DEFAULT_IMAGE_MAX_SIDE, maxBytes: ceiling }
    );

    expect(DEFAULT_IMAGE_MAX_SIDE).toBe(1024);
    expect(DEFAULT_IMAGE_MAX_BYTES).toBe(512 * 1024);
    expect(Math.max(attachment.width ?? 0, attachment.height ?? 0)).toBeLessThanOrEqual(1024);
    const decodedSize = Math.floor(((attachment.base64?.length ?? 0) * 3) / 4);
    expect(decodedSize).toBeLessThanOrEqual(ceiling);
    expect(fakeManipulator).toHaveBeenCalledTimes(2);
  });
});
