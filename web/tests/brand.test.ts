import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as brand from "@/core/brand";

const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const print = (text: string) => createHash("sha256").update(text).digest("hex");
const drawing = (svg: string) => svg.slice(svg.indexOf("<title>"));

describe("the brand", () => {
  it("uses the supplied artwork, unchanged", () => {
    expect(print(read("src/brand/PomBop-Espresso.svg"))).toBe("84490a537df702d1ac24c558e8284fb256b0c02f19ec673791f85088f56b52f0");
    expect(print(read("src/brand/PomBop-Ivory.svg"))).toBe("d6bab3aa3e4b4170927dfea0955d350c3812d72a5529eced7e4b5949757f42df");
    expect(readdirSync(join(root, "src/brand")).sort()).toEqual(["PomBop-Espresso.svg", "PomBop-Ivory.svg", "Velo-Espresso.svg", "Velo-Ivory.svg"]);
  });

  it("draws the same artwork as the iPhone app", () => {
    const assets = "../ios/VelaniGroom/Resources/Assets.xcassets";
    for (const [name, sets] of Object.entries({ PomBop: ["Logo", "LaunchLogo"], Velo: ["Velo"] })) {
      for (const ink of ["Espresso", "Ivory"]) {
        for (const set of sets) expect(drawing(read(`${assets}/${set}.imageset/${name}-${ink}.svg`)), `${set} ${ink}`).toBe(drawing(read(`src/brand/${name}-${ink}.svg`)));
      }
    }
  });

  it("holds the same name, sizes and colors as the iPhone app", () => {
    const swift = read("../ios/VelaniGroom/Design/Brand.swift");
    const area = (name: string, part: string) => new RegExp(`static let ${name} = Artwork\\([^]*?${part}: CG(?:Size|Rect)\\(([^)]*)\\)`).exec(swift)?.[1]?.match(/\d+/g)?.map(Number);
    expect(swift).toContain(`static let name = "${brand.brandName}"`);
    for (const [name, art] of [["logo", brand.logoArt], ["velo", brand.veloArt]] as const) {
      expect(area(name, "file")).toEqual(art.file);
      expect(area(name, "drawn")).toEqual(art.drawn);
      expect(area(name, "velo")).toEqual(art.velo);
    }
    const css = read("src/app/globals.css");
    for (const [name, art] of [["logo", brand.logoArt], ["velo", brand.veloArt]] as const) {
      const rule = new RegExp(`\\.${name}-art \\{([^}]*)\\}`).exec(css)?.[1]?.match(/\d+/g)?.map(Number);
      expect(rule).toEqual([...art.file, ...art.drawn]);
    }
    expect(swift).toContain("static let nameTop = 767.0");
    expect(css.match(/767 \/ 1200/g)).toHaveLength(2);
    const launch = read("../ios/VelaniGroom/Resources/Assets.xcassets/LaunchLogo.imageset/PomBop-Espresso.svg");
    expect(launch).toContain('width="314"');
    expect(css).toMatch(/\.starting-logo \{\s*width: 314px;/);
    // The browser's own bars, one color for the light page and one for the dark.
    const bars = [...read("src/app/layout.tsx").matchAll(/color: "(#[0-9a-f]{6})"/g)].map((one) => one[1]);
    expect(bars).toEqual([...css.matchAll(/^\s+--screen: (#[0-9a-f]{6});/gm)].map((one) => one[1]));
    expect(css).toContain("--espresso: #321b11;");
    expect(css).toContain("--ivory: #fff5e7;");
    const palette = read("../ios/VelaniGroom/Design/Palette.swift");
    expect(palette).toContain("static let espresso: UInt32 = 0x321B11");
    expect(palette).toContain("static let ivory: UInt32 = 0xFFF5E7");
  });

  it("says PomBop wherever a person reads the product's name", () => {
    const files = (folder: string): string[] =>
      readdirSync(join(root, folder), { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(`${folder}/${one.name}`) : /\.(tsx?|css|json)$/.test(one.name) ? [`${folder}/${one.name}`] : []));
    // In small letters it is a domain, a cookie or a header, and those keep their names.
    const old = files("src").filter((path) => path !== "src/core/brand.ts" && /VELANI|Velani/.test(read(path)));
    expect(old).toEqual([]);
    expect(existsSync(join(root, "src/app/icon.svg"))).toBe(true);
  });
});
