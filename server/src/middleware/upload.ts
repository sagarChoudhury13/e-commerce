import multer from 'multer';

// Configure Multer to use memory storage
const storage = multer.memoryStorage();
export const upload = multer({ storage });


// Extracts the Cloudinary public id from a delivery URL, e.g.
// https://res.cloudinary.com/demo/image/upload/v1312461204/ecommerce_products/sample.jpg
// -> "ecommerce_products/sample". Returns null for non-Cloudinary URLs
// (e.g. seeded Unsplash images) or unparseable inputs.
export const extractCloudinaryPublicId = (url: string): string | null => {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "res.cloudinary.com") return null;

    const marker = "/image/upload/";
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return null;

    let rest = parsed.pathname.slice(idx + marker.length).replace(/^v\d+\//, "");
    rest = decodeURIComponent(rest);
    return rest.replace(/\.[^./]+$/, "") || null;
  } catch {
    return null;
  }
};
