// Dish photos, small enough to keep on the phone and show with no connection.
const SIZE = 240;

/** An image file or data URL, centre-cropped to a small square JPEG data URL. */
export function shrinkImage(source) {
  return new Promise((resolve, reject) => {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const img = new Image();
    const done = () => {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
    };
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.min(SIZE, side);
      canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
      done();
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => {
      done();
      reject(new Error('That file is not a picture.'));
    };
    img.src = url;
  });
}

/** Dish ids -> how often they sold, best first. */
export function popularDishes(sales, limit = 12) {
  const counts = new Map();
  for (const s of sales) for (const i of s.items || []) counts.set(i.menuItemId, (counts.get(i.menuItemId) || 0) + i.quantity);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}
