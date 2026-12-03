import { createMediaStorageAdapter } from "@/lib/media/cloudinary-adapter";
import type {
  MediaStorageAdapter,
  MediaUploadOptions,
  MediaUploadResult,
} from "@/types/media";

/**
 * Servicio de dominio para subir fotografías de catálogo (docs/02_ARCHITECTURE.md §4).
 * Desacopla la interfaz de administración del proveedor concreto mediante `MediaStorageAdapter`.
 */
export async function uploadCatalogImage(
  file: Blob,
  options?: MediaUploadOptions,
  adapter?: MediaStorageAdapter,
): Promise<MediaUploadResult> {
  const resolvedAdapter = adapter ?? createMediaStorageAdapter();
  return resolvedAdapter.uploadProductImage(file, options);
}
