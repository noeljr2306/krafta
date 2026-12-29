import { FILE_TYPES, type FileExtension } from "./file-type.js";

/** `name` must say nothing about the person: keys can appear in logs and signed URLs. */
export function idDocumentKey(name: string, extension: FileExtension): string {
  return `id-documents/${name}.${extension}`;
}

export function contentTypeOf(key: string): string {
  const extension = key.slice(key.lastIndexOf(".") + 1) as FileExtension;
  return FILE_TYPES[extension]?.contentType ?? "application/octet-stream";
}
