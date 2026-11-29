import { DataTexture, NearestFilter, RGBAFormat, UnsignedByteType } from 'three';

/**
 * Per-building GPU state, 5 RGBA8 textures indexed by building id:
 *  s0: debt, exposure, level/10, floors/10
 *  s1: lens colour (sRGB) + lens strength
 *  s2: build progress, highlight, dim, activity
 *  s3: symptom bits lo, symptom bits hi, tier/4, seed
 *  s4: facade first texel (24-bit RGB) + facade function count (A)
 */
export class StateTextures {
  readonly width: number;
  readonly s0: DataTexture;
  readonly s1: DataTexture;
  readonly s2: DataTexture;
  readonly s3: DataTexture;
  readonly s4: DataTexture;
  readonly d0: Uint8Array;
  readonly d1: Uint8Array;
  readonly d2: Uint8Array;
  readonly d3: Uint8Array;
  readonly d4: Uint8Array;
  private dirty = [false, false, false, false, false];

  constructor(count: number) {
    this.width = Math.max(1, Math.ceil(Math.sqrt(count)));
    const n = this.width * this.width * 4;
    this.d0 = new Uint8Array(n);
    this.d1 = new Uint8Array(n);
    this.d2 = new Uint8Array(n);
    this.d3 = new Uint8Array(n);
    this.d4 = new Uint8Array(n);
    const make = (d: Uint8Array) => {
      const t = new DataTexture(d, this.width, this.width, RGBAFormat, UnsignedByteType);
      t.magFilter = NearestFilter;
      t.minFilter = NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    this.s0 = make(this.d0);
    this.s1 = make(this.d1);
    this.s2 = make(this.d2);
    this.s3 = make(this.d3);
    this.s4 = make(this.d4);
  }

  touch(which: 0 | 1 | 2 | 3 | 4) {
    this.dirty[which] = true;
  }

  flush() {
    const tex = [this.s0, this.s1, this.s2, this.s3, this.s4];
    for (let i = 0; i < tex.length; i++) {
      if (this.dirty[i]) {
        tex[i].needsUpdate = true;
        this.dirty[i] = false;
      }
    }
  }

  dispose() {
    this.s0.dispose();
    this.s1.dispose();
    this.s2.dispose();
    this.s3.dispose();
    this.s4.dispose();
  }
}
