const ALLOWED_MIMES = new Set([
  'video/webm',
  'video/mp4',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/**
 * Validates file magic bytes against declared MIME type to defend against MIME spoofing.
 */
export function validateMagicBytes(buffer: Buffer, declaredMime: string): boolean {
  if (!ALLOWED_MIMES.has(declaredMime) || buffer.length < 12) {
    return false;
  }

  // JPEG: FF D8 FF
  if (declaredMime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (declaredMime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }

  // WebP: RIFF....WEBP
  if (declaredMime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  // WebM / Matroska: 1A 45 DF A3
  if (declaredMime === 'video/webm') {
    return (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    );
  }

  // MP4 / ISO Base Media: 'ftyp' at offset 4
  if (declaredMime === 'video/mp4') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }

  return false;
}

export function extensionForMime(mime: string): string {
  switch (mime) {
    case 'video/webm':
      return 'webm';
    case 'video/mp4':
      return 'mp4';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'jpg';
  }
}
