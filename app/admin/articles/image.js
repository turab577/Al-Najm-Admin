// Client-side: shrink big photos before upload (max 1800px wide, WebP), so uploads are fast and under the 4 MB limit.
export const TYPES = ["image/jpeg", "image/png", "image/webp"];
export async function prepareImage(file) {
  if (!TYPES.includes(file.type)) throw new Error("Use a JPG, PNG or WebP image.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Image is larger than 20 MB.");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / bmp.width);
  if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.85));
  if (!blob || blob.size > 4 * 1024 * 1024) throw new Error("Image is too large even after compression.");
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".webp", { type: "image/webp" });
}
export const altFrom = (name = "") => name.replace(/\.\w+$/, "").replace(/[-_]+/g, " ").trim().slice(0, 120);
