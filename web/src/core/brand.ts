/**
 * The brand in one place. The files in src/brand are the supplied ones and are
 * never redrawn, recolored or set in a font. The colors are in globals.css, and
 * the same numbers are there and in the iPhone app's Design/Brand.swift.
 */

/** The product's name. It is the same in every language. VELANI is the company behind it. */
export const brandName = "PomBop";

type Area = readonly [left: number, top: number, width: number, height: number];

/** Where things are in an artwork's file, in the file's own units. */
export interface Artwork {
  readonly file: readonly [width: number, height: number];
  /** What is drawn, without the empty border the file has around it. */
  readonly drawn: Area;
  /** Velo alone. */
  readonly velo: Area;
}

/** Velo over the lettering. */
export const logoArt = { file: [1322, 1200], drawn: [77, 177, 1169, 922], velo: [334, 177, 655, 560] } as const satisfies Artwork;

/** Velo alone. */
export const veloArt = { file: [1440, 1280], drawn: [66, 80, 1309, 1120], velo: [66, 80, 1309, 1120] } as const satisfies Artwork;
