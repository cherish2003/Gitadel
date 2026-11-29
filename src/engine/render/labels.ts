import { Vector2 } from 'three';
import type { CityData } from '../data/types';
import { DEBT_RAMP, sampleRamp } from '../mapping/lenses';
import type { IsoCamera } from './camera';

interface LabelItem {
  el: HTMLDivElement;
  x: number;
  z: number;
  priority: number;
  /** Minimum on-screen district width (px) before the label shows. */
  minPx: number;
  widthTiles: number;
  visible: boolean;
}

const toCss = (c: [number, number, number]) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

/** District + Town Hall name plates as a DOM overlay with greedy collision culling. */
export class LabelLayer {
  readonly root: HTMLDivElement;
  private items: LabelItem[] = [];
  private readonly v = new Vector2();
  enabled = true;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'cc-labels';
    container.appendChild(this.root);
  }

  setData(data: CityData) {
    this.root.replaceChildren();
    this.items = [];
    const th = data.layout.townHall;
    const thEl = document.createElement('div');
    thEl.className = 'cc-label cc-label--townhall';
    thEl.style.display = 'none';
    thEl.innerHTML = `<span class="cc-label__tick"></span><span class="cc-label__name"></span><span class="cc-label__meta">TH ${data.stats.townHallLevel}</span>`;
    thEl.querySelector('.cc-label__name')!.textContent = data.repo.name;
    this.root.appendChild(thEl);
    this.items.push({ el: thEl, x: th.x + th.size / 2, z: th.y - 1.2, priority: 1e9, minPx: 0, widthTiles: 0, visible: false });
    for (const d of data.districts) {
      const el = document.createElement('div');
      el.className = 'cc-label';
      el.style.display = 'none';
      const name = d.name.length > 28 ? `…${d.name.slice(-27)}` : d.name;
      const dot = toCss(sampleRamp(DEBT_RAMP, d.avgDebt / 100));
      el.innerHTML = `<span class="cc-label__tick" style="background:${d.color}"></span><span class="cc-label__name"></span><span class="cc-label__meta"><i style="background:${dot}"></i>${d.fileCount}</span>`;
      el.querySelector('.cc-label__name')!.textContent = name;
      el.title = `${d.name} · ${d.fileCount} files · debt ${Math.round(d.avgDebt)}`;
      this.root.appendChild(el);
      this.items.push({ el, x: d.x + d.w / 2, z: d.y - 0.6, priority: d.fileCount, minPx: 90, widthTiles: d.w, visible: false });
    }
    this.items.sort((a, b) => b.priority - a.priority);
  }

  update(cam: IsoCamera) {
    if (!this.enabled) {
      for (const it of this.items) {
        if (it.visible) {
          it.el.style.display = 'none';
          it.visible = false;
        }
      }
      return;
    }
    const placed: [number, number, number, number][] = [];
    const ppt = cam.pixelsPerTile;
    for (const it of this.items) {
      cam.project(it.x, 0.8, it.z, this.v);
      const onScreen = this.v.x > -100 && this.v.y > -40 && this.v.x < cam.width + 100 && this.v.y < cam.height + 40;
      let show = onScreen && it.widthTiles * ppt * 0.7 >= it.minPx;
      let w = 0;
      let h = 0;
      if (show) {
        w = it.el.offsetWidth || 120;
        h = it.el.offsetHeight || 20;
        const x0 = this.v.x - w / 2;
        const y0 = this.v.y - h;
        for (const [a, b, c, d] of placed) {
          if (x0 < c && x0 + w > a && y0 < d && y0 + h > b) {
            show = false;
            break;
          }
        }
        if (show) placed.push([x0 - 4, y0 - 2, x0 + w + 4, y0 + h + 2]);
      }
      if (show) {
        it.el.style.transform = `translate(${Math.round(this.v.x - w / 2)}px, ${Math.round(this.v.y - h)}px)`;
        if (!it.visible) it.el.style.display = '';
      } else if (it.visible) it.el.style.display = 'none';
      if (!show && !it.visible) it.el.style.display = 'none';
      it.visible = show;
    }
  }

  dispose() {
    this.root.remove();
  }
}
