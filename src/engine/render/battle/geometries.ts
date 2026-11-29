import type { BufferGeometry } from 'three';
import { GeoBuilder, PART, lin } from '../buildings/geo';

const C = PART.Custom;

function build(fn: (b: GeoBuilder) => void): BufferGeometry {
  const b = new GeoBuilder();
  fn(b);
  return b.build();
}

const eyes = (b: GeoBuilder, y: number, z: number, spread: number, size = 0.035, color = '#ffffff') => {
  b.box(-spread, y, z, size, size, size * 0.6, lin(color), C);
  b.box(spread, y, z, size, size, size * 0.6, lin(color), C);
};

/** Bug units, one geometry per kind (in BUG_KINDS order). All face +z, about half a tile tall before scaling. */
export function bugGeometries(): BufferGeometry[] {
  const imp = build((b) => {
    const body = lin('#ff8c1a');
    const dark = lin('#4a2a0c');
    b.cylinder(0, 0.08, -0.12, 0.12, 0.13, 7, body, C, 'none', 0.08);
    b.box(0, 0.09, 0.02, 0.12, 0.1, 0.12, lin('#e0700a'), C);
    b.box(0, 0.1, 0.15, 0.14, 0.12, 0.12, body, C);
    eyes(b, 0.15, 0.21, 0.035);
    for (const z of [-0.06, 0.02, 0.1]) {
      b.box(-0.11, 0.0, z, 0.14, 0.03, 0.025, dark, C);
      b.box(0.11, 0.0, z, 0.14, 0.03, 0.025, dark, C);
    }
    b.box(-0.04, 0.2, 0.22, 0.02, 0.1, 0.02, dark, C);
    b.box(0.04, 0.2, 0.22, 0.02, 0.1, 0.02, dark, C);
  });
  const flipper = build((b) => {
    const body = lin('#9b4dff');
    const dark = lin('#4b1d8f');
    b.box(0, 0.05, 0, 0.22, 0.1, 0.3, body, C);
    b.box(0, 0.08, 0.17, 0.16, 0.08, 0.08, dark, C);
    eyes(b, 0.13, 0.21, 0.04, 0.03, '#ffe14d');
    // tail curling up and over
    b.box(0, 0.1, -0.2, 0.08, 0.08, 0.12, body, C);
    b.box(0, 0.18, -0.26, 0.07, 0.12, 0.07, body, C);
    b.box(0, 0.3, -0.22, 0.06, 0.08, 0.1, body, C);
    b.pyramid(0, 0.36, -0.14, 0.06, 0.06, -0.08, lin('#ff4d6d'), C, 'none');
    // claws
    for (const s of [-1, 1]) {
      b.box(s * 0.15, 0.05, 0.18, 0.05, 0.05, 0.12, dark, C);
      b.box(s * 0.17, 0.05, 0.26, 0.08, 0.06, 0.06, body, C);
    }
    for (const z of [-0.08, 0.0, 0.08]) {
      b.box(-0.15, 0.0, z, 0.1, 0.03, 0.025, dark, C);
      b.box(0.15, 0.0, z, 0.1, 0.03, 0.025, dark, C);
    }
  });
  const wraith = build((b) => {
    const glow = lin('#c8f7ff');
    b.cylinder(0, 0.04, 0, 0.17, 0.26, 8, glow, C, 'none', 0.13);
    b.cylinder(0, 0.3, 0, 0.13, 0.12, 8, glow, C, 'none', 0.04);
    // ragged hem
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.pyramid(Math.sin(a) * 0.14, 0.04, Math.cos(a) * 0.14, 0.06, 0.06, -0.06, glow, C, 'none');
    }
    eyes(b, 0.28, 0.12, 0.045, 0.045, '#10303a');
    b.box(0, 0.22, 0.13, 0.05, 0.05, 0.02, lin('#10303a'), C);
  });
  const golem = build((b) => {
    const stone = lin('#8d96a3');
    const dark = lin('#5d6570');
    const moss = lin('#6c8f2a');
    b.box(-0.09, 0, 0, 0.12, 0.16, 0.14, dark, C);
    b.box(0.09, 0, 0, 0.12, 0.16, 0.14, dark, C);
    b.box(0, 0.16, 0, 0.36, 0.22, 0.24, stone, C);
    b.box(0, 0.38, 0.02, 0.2, 0.14, 0.18, stone, C);
    b.box(0.06, 0.37, 0.04, 0.1, 0.05, 0.12, moss, C);
    eyes(b, 0.43, 0.115, 0.05, 0.04, '#ffb703');
    b.box(-0.24, 0.1, 0.03, 0.12, 0.26, 0.14, stone, C);
    b.box(0.24, 0.1, 0.03, 0.12, 0.26, 0.14, stone, C);
    b.box(-0.06, 0.3, -0.12, 0.1, 0.08, 0.04, moss, C);
  });
  const zombie = build((b) => {
    const skin = lin('#7ccf4f');
    b.box(-0.05, 0, 0, 0.07, 0.17, 0.08, lin('#2f3e6b'), C);
    b.box(0.05, 0, 0, 0.07, 0.17, 0.08, lin('#2f3e6b'), C);
    b.box(0, 0.17, 0, 0.2, 0.18, 0.11, lin('#8a6a4a'), C);
    b.box(0, 0.35, 0, 0.14, 0.13, 0.13, skin, C);
    eyes(b, 0.4, 0.07, 0.035, 0.03, '#ff3b30');
    // arms reaching forward
    b.box(-0.12, 0.28, 0.1, 0.05, 0.05, 0.2, skin, C);
    b.box(0.12, 0.28, 0.1, 0.05, 0.05, 0.2, skin, C);
  });
  return [imp, flipper, wraith, golem, zombie];
}

/** Projectiles in TowerStats.projectile order: arrow, ball, bolt. Arrows point along +z. */
export function shotGeometries(): BufferGeometry[] {
  const arrow = build((b) => {
    b.box(0, -0.02, 0, 0.035, 0.035, 0.42, lin('#fff4d6'), C);
    b.pyramid(0, -0.03, 0.24, 0.07, 0.07, 0.06, lin('#ffd23f'), C, 'none');
  });
  const ball = build((b) => {
    b.cylinder(0, -0.09, 0, 0.07, 0.06, 8, lin('#3a3a3a'), C, 'none', 0.1);
    b.cylinder(0, -0.03, 0, 0.1, 0.06, 8, lin('#2a2a2a'), C, 'none', 0.07);
    b.box(0, 0.03, 0, 0.05, 0.05, 0.05, lin('#ff7b00'), C);
  });
  const bolt = build((b) => {
    b.pyramid(0, 0, 0, 0.16, 0.16, 0.2, lin('#a5f3fc'), C, 'none');
    b.pyramid(0, 0, 0, 0.16, 0.16, -0.2, lin('#22d3ee'), C, 'none');
  });
  return [arrow, ball, bolt];
}

/** Defenses: unit tower, integration cannon, e2e sentinel (all sit on a roof), the type-wall fence and a perk gem. */
export function defenseGeometries() {
  const unit = build((b) => {
    const stone = lin('#d9d4c7');
    b.cylinder(0, 0, 0, 0.2, 0.42, 8, stone, C, 'none', 0.17);
    b.crenellations(0, 0.42, 0, 0.4, 0.4, 0.07, stone, C, 'none');
    b.box(0, 0.42, 0, 0.3, 0.04, 0.3, lin('#b8b0a0'), C);
    b.pyramid(0, 0.5, 0, 0.3, 0.3, 0.26, lin('#3d8bfd'), C, 'none');
    b.box(0, 0.76, 0, 0.02, 0.22, 0.02, lin('#5b4030'), C);
    b.tri([0.01, 0.97, 0], [0.01, 0.85, 0], [0.18, 0.91, 0], lin('#3d8bfd'), C, [0, 0, 0]);
    b.tri([0.01, 0.85, 0], [0.01, 0.97, 0], [0.18, 0.91, 0], lin('#2c6fd6'), C, [0, 0, 0]);
    b.box(0, 0.2, 0.17, 0.05, 0.1, 0.02, lin('#1b1b1b'), C);
  });
  const integration = build((b) => {
    const wood = lin('#8a5a35');
    b.box(0, 0, 0, 0.5, 0.1, 0.46, wood, C);
    b.box(0, 0.1, 0, 0.36, 0.08, 0.34, lin('#a06a40'), C);
    b.box(-0.17, 0.02, 0.0, 0.05, 0.2, 0.2, lin('#3a2a1c'), C);
    b.box(0.17, 0.02, 0.0, 0.05, 0.2, 0.2, lin('#3a2a1c'), C);
    b.box(0, 0.2, 0.08, 0.16, 0.16, 0.5, lin('#2c2f33'), C);
    b.box(0, 0.2, 0.34, 0.2, 0.2, 0.05, lin('#1c1e21'), C);
    b.box(0, 0.37, -0.1, 0.12, 0.05, 0.12, lin('#ff5d5d'), C);
  });
  const e2e = build((b) => {
    b.box(0, 0, 0, 0.5, 0.18, 0.5, lin('#cfc7b5'), C);
    b.cylinder(0, 0.18, 0, 0.12, 0.5, 6, lin('#e9e2d2'), C, 'none', 0.09);
    b.pyramid(0, 0.72, 0, 0.3, 0.3, 0.3, lin('#a5f3fc'), C, 'none');
    b.pyramid(0, 0.72, 0, 0.3, 0.3, -0.24, lin('#22d3ee'), C, 'none');
  });
  const fence = build((b) => {
    const post = lin('#1f9e93');
    const rail = lin('#2ec4b6');
    for (const [x, z] of [
      [-0.5, -0.5],
      [0, -0.5],
      [0.5, -0.5],
      [-0.5, 0],
      [0.5, 0],
      [-0.5, 0.5],
      [0, 0.5],
      [0.5, 0.5],
    ] as const) b.box(x, 0, z, 0.05, 0.5, 0.05, post, C);
    for (const y of [0.18, 0.38]) {
      b.box(0, y, -0.5, 1.0, 0.04, 0.03, rail, C);
      b.box(0, y, 0.5, 1.0, 0.04, 0.03, rail, C);
      b.box(-0.5, y, 0, 0.03, 0.04, 1.0, rail, C);
      b.box(0.5, y, 0, 0.03, 0.04, 1.0, rail, C);
    }
  });
  const gem = build((b) => {
    b.pyramid(0, 0, 0, 0.1, 0.1, 0.09, lin('#ffffff'), C, 'none');
    b.pyramid(0, 0, 0, 0.1, 0.1, -0.09, lin('#dddddd'), C, 'none');
  });
  return { unit, integration, e2e, fence, gem };
}
