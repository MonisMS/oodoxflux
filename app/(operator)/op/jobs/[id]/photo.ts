import { ApiError } from "@/lib/api-client";

const LONGEST_SIDE = 1600;

/** Makes a phone photo small enough to send over a weak signal. */
export async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!image) throw new ApiError(400, "BAD_PHOTO", "This photo cannot be read. Take it again.");
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!small) throw new ApiError(400, "BAD_PHOTO", "This photo cannot be read. Take it again.");
  return small;
}
