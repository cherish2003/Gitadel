export interface PackItem {
  w: number;
  h: number;
  /** Output: position inside the bin. */
  x?: number;
  y?: number;
}

/**
 * Skyline bottom-left packer with a fixed bin width. Places every item (the bin grows downward) and returns the
 * used height. Items should be pre-sorted (tallest first) for tight packing. O(n · segments).
 */
export function skylinePack(items: PackItem[], width: number): { width: number; height: number } {
  // skyline segments as parallel arrays: x, y, w
  let sx: number[] = [0];
  let sy: number[] = [0];
  let sw: number[] = [width];
  let usedW = 0;
  let usedH = 0;

  for (const it of items) {
    let bestY = Infinity;
    let bestX = 0;
    let bestI = -1;
    for (let i = 0; i < sx.length; i++) {
      const x = sx[i];
      if (x + it.w > width) break;
      let remaining = it.w;
      let y = 0;
      let j = i;
      while (remaining > 0 && j < sx.length) {
        y = Math.max(y, sy[j]);
        remaining -= sw[j];
        j++;
      }
      if (remaining > 0) continue;
      if (y < bestY || (y === bestY && x < bestX)) {
        bestY = y;
        bestX = x;
        bestI = i;
      }
    }
    if (bestI < 0) {
      // Item wider than the bin: place it below everything.
      bestX = 0;
      bestY = usedH;
    }
    it.x = bestX;
    it.y = bestY;
    usedW = Math.max(usedW, bestX + it.w);
    usedH = Math.max(usedH, bestY + it.h);

    // Insert the new segment and trim the segments it covers.
    const nx: number[] = [];
    const ny: number[] = [];
    const nw: number[] = [];
    const left = bestX;
    const right = bestX + it.w;
    let inserted = false;
    for (let i = 0; i < sx.length; i++) {
      const a = sx[i];
      const b = sx[i] + sw[i];
      if (b <= left || a >= right) {
        if (a >= right && !inserted) {
          nx.push(left);
          ny.push(bestY + it.h);
          nw.push(it.w);
          inserted = true;
        }
        nx.push(a);
        ny.push(sy[i]);
        nw.push(sw[i]);
        continue;
      }
      if (a < left) {
        nx.push(a);
        ny.push(sy[i]);
        nw.push(left - a);
      }
      if (!inserted) {
        nx.push(left);
        ny.push(bestY + it.h);
        nw.push(it.w);
        inserted = true;
      }
      if (b > right) {
        nx.push(right);
        ny.push(sy[i]);
        nw.push(b - right);
      }
    }
    if (!inserted) {
      nx.push(left);
      ny.push(bestY + it.h);
      nw.push(Math.min(it.w, width - left));
    }
    // merge neighbours at equal height
    sx = [nx[0]];
    sy = [ny[0]];
    sw = [nw[0]];
    for (let i = 1; i < nx.length; i++) {
      const last = sx.length - 1;
      if (ny[i] === sy[last] && sx[last] + sw[last] === nx[i]) sw[last] += nw[i];
      else {
        sx.push(nx[i]);
        sy.push(ny[i]);
        sw.push(nw[i]);
      }
    }
  }
  return { width: usedW, height: usedH };
}
