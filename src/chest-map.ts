import { AfterViewInit, Component, DestroyRef, ElementRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { AreaMap, Chest, ItemRow } from './save-reader';
import { ItemIconComponent } from './item-icon';

const ground = { land: '#e5ebd2', edge: '#c4d3b4', water: '#a4cddd', floor: '#efddc5' };
const features: Record<string, string> = {
  building: '#a88a9d', landmark: '#c78f49', exit: '#dfbf66', furniture: '#b38d72',
  fence: '#9a825e', path: '#dbc396', tree: '#729968', crop: '#a3b67d',
};

@Component({
  selector: 'mistria-chest-map',
  imports: [ButtonModule, ItemIconComponent, TableModule],
  template: `
    <div class="map-layout">
      <div>
        <div class="map-tools">
          <button pButton severity="secondary" size="small" (click)="fit()">Fit area</button>
          <button pButton severity="secondary" size="small" (click)="centerChest()">Center chest</button>
          <span class="spacer"></span>
          <button pButton severity="secondary" size="small" aria-label="Zoom out" (click)="changeZoom(1 / 1.4)">−</button>
          <button pButton severity="secondary" size="small" aria-label="Zoom in" (click)="changeZoom(1.4)">+</button>
        </div>
        <div class="map-stage" #stage (pointerdown)="panStart($event)" (pointermove)="panMove($event)"
          (pointerup)="drag = undefined" (pointercancel)="drag = undefined" (wheel)="wheel($event)">
          <canvas #canvas [attr.aria-label]="area().name + ' schematic map'"></canvas>
          @for (chest of area().chests; track chest.id) {
            @let point = position(chest.x, chest.y);
            <button type="button" class="map-pin" [class.current]="chest.id === selected().id"
              [style.left.px]="point[0]" [style.top.px]="point[1]" [hidden]="!inView(point)"
              [attr.aria-label]="chest.label + ' at ' + chest.position"
              (click)="selectChest.emit(chest)"></button>
          }
          @if (picked(); as item) {
            @let point = position(selected().x, selected().y);
            @if (inView(point)) {
              <div class="map-callout" [style.left.px]="calloutX(point[0])" [style.top.px]="calloutY(point[1])">
                <mistria-item-icon [symbol]="item.symbol" [image]="icons().get(item.itemId)" />
                {{ item.name }} ×{{ item.quantity }}
              </div>
            }
          }
        </div>
      </div>
      <section class="map-inventory" aria-label="Chest contents">
        <label for="map-chest-select">Chest</label>
        <select id="map-chest-select" class="p-select native-select" [value]="selected().id"
          (change)="chooseChest($any($event.target).value)">
          @for (chest of area().chests; track chest.id) {
            <option [value]="chest.id" [selected]="chest.id === selected().id">{{ chest.label }} {{ chest.position }}</option>
          }
        </select>
        <p class="map-caption">{{ totalQuantity() }} items in this chest</p>
        <p-table [value]="contents()" [scrollable]="true" scrollHeight="375px" size="small">
          <ng-template #header><tr><th>Item</th><th class="number">Qty</th></tr></ng-template>
          <ng-template #body let-item>
            <tr [class.map-match]="item.itemId === picked()?.itemId">
              <td><span class="item-name">
                <mistria-item-icon [symbol]="item.symbol" [image]="icons().get(item.itemId)" />
                <span>{{ item.name }} @if (item.variant) { <small>({{ item.variant }})</small> }</span>
              </span></td><td class="number">{{ item.quantity }}</td>
            </tr>
          </ng-template>
          <ng-template #emptymessage><tr><td colspan="2">This chest is empty.</td></tr></ng-template>
        </p-table>
      </section>
    </div>
  `,
})
export class ChestMapComponent implements AfterViewInit {
  readonly area = input.required<AreaMap>();
  readonly selected = input.required<Chest>();
  readonly picked = input<ItemRow>();
  readonly contents = input.required<ItemRow[]>();
  readonly icons = input.required<Map<string, string>>();
  readonly selectChest = output<Chest>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly stage = viewChild.required<ElementRef<HTMLDivElement>>('stage');
  private readonly destroy = inject(DestroyRef);
  private readonly size = signal<[number, number]>([1, 1]);
  private readonly center = signal<[number, number]>([0, 0]);
  private readonly zoom = signal(1);
  drag?: { pointerId: number; x: number; y: number; center: [number, number] };

  constructor() {
    effect(() => {
      if (this.size()[0] > 1) this.draw();
    });
  }

  ngAfterViewInit(): void {
    this.centerChest();
    const observe = new ResizeObserver(([entry]) => {
      this.size.set([entry.contentRect.width, entry.contentRect.height]);
    });
    observe.observe(this.stage().nativeElement);
    this.destroy.onDestroy(() => observe.disconnect());
  }

  totalQuantity(): number {
    return this.contents().reduce((count, row) => count + row.quantity, 0);
  }

  chooseChest(id: string): void {
    const chest = this.area().chests.find((entry) => entry.id === id);
    if (chest) {
      this.center.set([chest.x, chest.y]);
      this.selectChest.emit(chest);
    }
  }

  fit(): void {
    const area = this.area();
    this.zoom.set(1);
    this.center.set([area.width / 2, area.height / 2]);
  }

  centerChest(): void {
    this.zoom.set(Math.max(1, Math.max(this.area().width, this.area().height) / 110));
    this.center.set([this.selected().x, this.selected().y]);
  }

  changeZoom(factor: number): void {
    this.zoom.update((value) => Math.min(15, Math.max(1, value * factor)));
  }

  wheel(event: WheelEvent): void {
    event.preventDefault();
    const [width, height] = this.size();
    const bounds = this.stage().nativeElement.getBoundingClientRect();
    const x = event.clientX - bounds.left - this.stage().nativeElement.clientLeft;
    const y = event.clientY - bounds.top - this.stage().nativeElement.clientTop;
    const [left, top] = this.position(0, 0);
    const scale = this.scale();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
    this.changeZoom(Math.exp(-delta * 0.0025));
    const nextScale = this.scale();
    if (nextScale !== scale) {
      this.center.set([(x - left) / scale + (width / 2 - x) / nextScale,
        (y - top) / scale + (height / 2 - y) / nextScale]);
    }
  }

  panStart(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    this.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, center: this.center() };
    this.stage().nativeElement.setPointerCapture(event.pointerId);
  }

  panMove(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) return;
    const { x, y, center } = this.drag;
    const scale = this.scale();
    this.center.set([center[0] - (event.clientX - x) / scale, center[1] - (event.clientY - y) / scale]);
  }

  private scale(): number {
    const [width, height] = this.size();
    return Math.max(0.01, Math.min((width - 32) / this.area().width, (height - 32) / this.area().height)) * this.zoom();
  }

  position(x: number, y: number): [number, number] {
    const [width, height] = this.size();
    const [cx, cy] = this.center();
    const scale = this.scale();
    const aw = this.area().width, ah = this.area().height;
    const halfWidth = (width - 32) / 2 / scale, halfHeight = (height - 32) / 2 / scale;
    const mx = halfWidth * 2 >= aw ? aw / 2 : Math.min(aw - halfWidth, Math.max(halfWidth, cx));
    const my = halfHeight * 2 >= ah ? ah / 2 : Math.min(ah - halfHeight, Math.max(halfHeight, cy));
    return [width / 2 + (x - mx) * scale, height / 2 + (y - my) * scale];
  }

  inView([x, y]: [number, number]): boolean {
    const [width, height] = this.size();
    return x >= 9 && y >= 9 && x < width - 9 && y < height - 9;
  }

  calloutX(x: number): number {
    const width = this.size()[0];
    const margin = Math.min(115, width / 2);
    return Math.min(width - margin, Math.max(margin, x));
  }

  calloutY(y: number): number {
    return y > 47 ? y - 39 : y + 14;
  }

  private draw(): void {
    const canvas = this.canvas().nativeElement;
    const [width, height] = this.size();
    const ratio = window.devicePixelRatio;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(ratio, ratio);
    context.fillStyle = '#eef0eb';
    context.fillRect(0, 0, width, height);
    const area = this.area();
    const scale = this.scale();
    const [left, top] = this.position(0, 0);
    const rect = (x: number, y: number, w: number, h: number, color: string) => {
      context.fillStyle = color;
      context.fillRect(left + x * scale, top + y * scale, w * scale, h * scale);
    };
    rect(0, 0, area.width, area.height, area.outdoor ? ground.land : '#dfd7c8');
    for (const [x, y, right, bottom, color] of area.terrain) rect(x, y, right - x, bottom - y, ground[color]);
    const step = [2, 5, 10, 20, 50, 100].find((value) => value * scale >= 42) ?? 100;
    for (let x = 0; x <= area.width; x += step) rect(x, 0, 0.55 / scale, area.height, '#ffffff65');
    for (let y = 0; y <= area.height; y += step) rect(0, y, area.width, 0.55 / scale, '#ffffff65');
    for (const [x, y, w, h, kind] of area.landmarks) rect(x, y, w, h, features[kind] ?? '#b38d72');

    const boxes: [number, number, number][] = [];
    context.font = '600 11px system-ui, sans-serif';
    for (const [x, y, w, h, kind, label] of area.landmarks) {
      if (!['building', 'landmark', 'exit'].includes(kind)
        && !(kind === 'furniture' && /bed|table|fireplace|feed trough|incubator/i.test(label))) continue;
      const [sx, sy] = this.position(x + w / 2, y + h);
      const span = context.measureText(label).width + 8;
      const start = sx - span / 2;
      if (start < 0 || start + span > width || sy < 15 || sy > height - 16
        || boxes.some(([bx, by, bw]) => Math.abs(by - sy) < 15 && bx < start + span && bx + bw > start)) continue;
      boxes.push([start, sy, span]);
      context.fillStyle = '#fffdf2';
      context.fillRect(start, sy, span, 15);
      context.fillStyle = '#354333';
      context.fillText(label, start + 4, sy + 11);
    }
  }
}
