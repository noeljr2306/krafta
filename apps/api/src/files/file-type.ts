/** The file types accepted for an ID document. */
export const FILE_TYPES = {
  jpg: { contentType: "image/jpeg", signature: Buffer.from([0xff, 0xd8, 0xff]) },
  png: { contentType: "image/png", signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  pdf: { contentType: "application/pdf", signature: Buffer.from("%PDF-") },
} as const;
export type FileExtension = keyof typeof FILE_TYPES;

const EXTENSIONS = Object.keys(FILE_TYPES) as FileExtension[];

/** Decides the type from the first bytes. A file's name and declared type can say anything. */
export function detectFileType(file: Buffer): FileExtension | undefined {
  return EXTENSIONS.find((extension) => {
    const { signature } = FILE_TYPES[extension];
    return file.subarray(0, signature.length).equals(signature);
  });
}
