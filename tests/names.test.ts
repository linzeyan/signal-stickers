import { expect, test } from "vitest";
import { fileNames } from "../src/download";
import { kindOf } from "../src/source";
import { packName } from "../src/telegram";

test.each([
  ["https://t.me/addstickers/HotCherry", "HotCherry"],
  ["t.me/addstickers/pack_by_bot?x=1", "pack_by_bot"],
  ["tg://addstickers?set=HotCherry", "HotCherry"],
  ["https://t.me/addemoji/SmallOnes", "SmallOnes"],
  ["看這包 https://t.me/addstickers/HotCherry 很可愛", "HotCherry"],
  ["  HotCherry ", "HotCherry"],
  ["https://t.me/durov", null],
  ["https://example.com/", null],
  ["", null],
])("reads the pack name from %j", (text, name) => expect(packName(text)).toBe(name));

test("numbers sort in pack order, and the emoji survives into the name", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    name: `cat ${i}.gif`,
    emoji: i ? "" : "😂",
  }));
  const names = fileNames(items);
  expect(names[0]).toBe("01-😂.png");
  expect(names[11]).toBe("12-cat 11.png");
  expect([...names].sort()).toEqual(names);
});

test("splits at 200, because Signal ignores the rest", () => {
  const names = fileNames(Array.from({ length: 201 }, () => ({ name: "a/b:c.png", emoji: "" })));
  expect(names[199]).toBe("第 1 包/200-a_b_c.png");
  expect(names[200]).toBe("第 2 包/001-a_b_c.png");
});

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const pngWith = (type: string) =>
  bytes(
    [137],
    "PNG",
    [13, 10, 26, 10],
    [0, 0, 0, 0],
    type,
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    "IDAT",
    [0, 0, 0, 0],
  );

test.each([
  ["gif", bytes("GIF89a")],
  ["tgs", bytes([0x1f, 0x8b, 8])],
  ["webm", bytes([0x1a, 0x45, 0xdf, 0xa3])],
  ["animated-png", pngWith("acTL")],
  ["image", pngWith("sRGB")],
  ["animated-webp", bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0], [0x12])],
  ["image", bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0], [0x10])],
  ["image", bytes([0xff, 0xd8, 0xff])],
])("knows %s by its content, not its name", (kind, data) => expect(kindOf(data)).toBe(kind));
