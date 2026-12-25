/** The size in pixels of a picture file someone chose, or null when the browser can't open it. Module: uploads. */
export async function pictureSize(file: File) {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}
