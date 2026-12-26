/** A drawing that stands in for a photo of a dog. */
export const dogDrawing = (fur: string, ears: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#dfe6ea"/><ellipse cx="200" cy="330" rx="130" ry="110" fill="${fur}"/><circle cx="200" cy="150" r="78" fill="${fur}"/><ellipse cx="126" cy="150" rx="26" ry="56" fill="${ears}"/><ellipse cx="274" cy="150" rx="26" ry="56" fill="${ears}"/><circle cx="174" cy="140" r="8"/><circle cx="226" cy="140" r="8"/><ellipse cx="200" cy="172" rx="15" ry="11"/></svg>`;
export const drawing = (fur: string, ears: string): string => `data:image/svg+xml,${encodeURIComponent(dogDrawing(fur, ears))}`;
