export interface Palette {
  colors: Uint8Array;
  size: number;
  indexOf(bin: number): number;
}

const BINS = 1 << 18;
const OPAQUE = 7;

export const binOf = (r: number, g: number, b: number, a: number) =>
  ((a >> 5) << 15) | ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

interface Entry {
  bin: number;
  weight: number;
  point: [number, number, number, number];
}

interface Box {
  entries: Entry[];
  spread: number;
  axis: number;
}

export class Histogram {
  #count = new Float64Array(BINS);
  #sums = new Float64Array(BINS * 4);

  add(rgba: Uint8ClampedArray): void {
    for (let i = 0; i < rgba.length; i += 4) {
      const a = rgba[i + 3]!;
      if (a < 8) continue;
      const bin = binOf(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, a);
      this.#count[bin]!++;
      for (let c = 0; c < 4; c++) this.#sums[bin * 4 + c]! += rgba[i + c]!;
    }
  }

  #entries(): Entry[] {
    const entries: Entry[] = [];
    for (let bin = 0; bin < BINS; bin++) {
      const weight = this.#count[bin]!;
      if (!weight) continue;
      const alpha = this.#sums[bin * 4 + 3]! / weight;
      const mean = (c: number) => (this.#sums[bin * 4 + c]! / weight) * (alpha / 255);
      entries.push({ bin, weight, point: [mean(0), mean(1), mean(2), alpha] });
    }
    return entries;
  }

  palette(size: number): Palette {
    const entries = this.#entries();
    const centers = refine(entries, split(entries, size - 1), 3);
    const colors = new Uint8Array(size * 4);
    centers.forEach(([r, g, b, a], index) => {
      const straight = (value: number) => Math.min(255, Math.round((value * 255) / Math.max(a, 1)));
      const alpha = a > 250 ? 255 : Math.round(a);
      colors.set([straight(r), straight(g), straight(b), alpha], (index + 1) * 4);
    });
    return { colors, size: centers.length + 1, indexOf: lookup(centers) };
  }
}

function measure(entries: Entry[]): Box {
  let total = 0;
  const sum = [0, 0, 0, 0];
  const squares = [0, 0, 0, 0];
  for (const { weight, point } of entries) {
    total += weight;
    for (let c = 0; c < 4; c++) {
      sum[c]! += weight * point[c]!;
      squares[c]! += weight * point[c]! ** 2;
    }
  }
  const spreads = sum.map((s, c) => squares[c]! - (s * s) / total);
  const spread = Math.max(...spreads);
  return { entries, spread, axis: spreads.indexOf(spread) };
}

function cut({ entries, axis }: Box): [Box, Box] {
  const sorted = entries.sort((a, b) => a.point[axis]! - b.point[axis]!);
  let total = 0;
  let sum = 0;
  for (const { weight, point } of sorted) {
    total += weight;
    sum += weight * point[axis]!;
  }
  let best = 1;
  let bestGain = -1;
  let left = 0;
  let leftSum = 0;
  for (let i = 1; i < sorted.length; i++) {
    const { weight, point } = sorted[i - 1]!;
    left += weight;
    leftSum += weight * point[axis]!;
    const gain = leftSum ** 2 / left + (sum - leftSum) ** 2 / (total - left);
    if (gain > bestGain) [best, bestGain] = [i, gain];
  }
  return [measure(sorted.slice(0, best)), measure(sorted.slice(best))];
}

type Center = [number, number, number, number];

function mean(entries: Entry[]): Center {
  const center: Center = [0, 0, 0, 0];
  let total = 0;
  for (const { weight, point } of entries) {
    total += weight;
    for (let c = 0; c < 4; c++) center[c]! += weight * point[c]!;
  }
  return center.map((value) => value / total) as Center;
}

function split(entries: Entry[], size: number): Center[] {
  if (!entries.length) return [];
  const boxes = [measure(entries)];
  while (boxes.length < size) {
    let widest = -1;
    for (let i = 0; i < boxes.length; i++)
      if (boxes[i]!.entries.length > 1 && (widest < 0 || boxes[i]!.spread > boxes[widest]!.spread))
        widest = i;
    if (widest < 0) break;
    boxes.splice(widest, 1, ...cut(boxes[widest]!));
  }
  return boxes.map((box) => mean(box.entries));
}

function nearest(centers: Center[], [r, g, b, a]: Center): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < centers.length; i++) {
    const c = centers[i]!;
    const distance = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2 + (c[3] - a) ** 2;
    if (distance < bestDistance) [best, bestDistance] = [i, distance];
  }
  return best;
}

function refine(entries: Entry[], start: Center[], rounds: number): Center[] {
  let centers = start;
  for (let round = 0; round < rounds; round++) {
    const groups = centers.map(() => [] as Entry[]);
    for (const entry of entries) groups[nearest(centers, entry.point)]!.push(entry);
    centers = groups.map((group, i) => (group.length ? mean(group) : centers[i]!));
  }
  return centers;
}

function lookup(centers: Center[]): Palette["indexOf"] {
  const known = new Uint8Array(BINS);
  return (bin) => {
    const found = known[bin]!;
    if (found) return found;
    const level = bin >> 15;
    const alpha = level === OPAQUE ? 255 : level * 32 + 16;
    const value = (shift: number) => ((((bin >> shift) & 31) * 8 + 4) * alpha) / 255;
    return (known[bin] = nearest(centers, [value(10), value(5), value(0), alpha]) + 1);
  };
}
