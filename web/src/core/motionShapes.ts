/**
 * The outline the app draws itself: the sole of the paw that works. It starts at a
 * point (M) and goes on in curves (C). The iPhone app holds the same text, and a test
 * fails when the two differ. Velo is not here: the supplied artwork is moved as it is.
 */
export const shapes = {
  pad: "M12 11.6C9 11.6 6.3 14.5 6.3 17C6.3 18.8 7.7 19.8 9.3 19.8C10.5 19.8 11.1 19.3 12 19.3C12.9 19.3 13.5 19.8 14.7 19.8C16.3 19.8 17.7 18.8 17.7 17C17.7 14.5 15 11.6 12 11.6Z",
} as const;
