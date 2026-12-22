// Photos, made lighter in the page before they are sent: the editor's and those of an import.
import { LIMITS } from '../../shared/recipe.ts';
import { tx } from './lang.ts';

/** A photo made lighter: at most 1600 px on its longest side, JPEG, under the server's limit. */
export async function shrink(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  for (const q of [0.85, 0.7, 0.55]) {
    const b = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', q));
    if (b && b.size <= LIMITS.photoBytes) return b;
  }
  throw new Error(tx('edit.photoTooBig'));
}
