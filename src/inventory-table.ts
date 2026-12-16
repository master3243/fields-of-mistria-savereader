import { Component, computed, effect, input, output, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Table, TableModule } from 'primeng/table';
import { ItemRow } from './save-reader';
import { ItemIconComponent } from './item-icon';

@Component({
  selector: 'mistria-inventory-table',
  imports: [ButtonModule, ItemIconComponent, TableModule],
  template: `
    <p-table #table [value]="displayRows()" dataKey="key" [stripedRows]="true"
      [scrollable]="true" scrollHeight="min(66vh, 40rem)"
      [virtualScroll]="rows().length > 30" [virtualScrollItemSize]="rowHeight" [rowTrackBy]="trackRow"
      [tableStyle]="{ 'min-width': '48rem', 'table-layout': 'fixed' }" size="small">
      <ng-template #colgroup>
        <colgroup>
          <col style="width: 23%"><col style="width: 5rem"><col style="width: 14%">
          <col style="width: 27%"><col style="width: 8rem">
          @if (detail()) { <col> }
        </colgroup>
      </ng-template>
      <ng-template #header>
        <tr>
          <th pSortableColumn="name">Item <p-sortIcon field="name" /></th>
          <th pSortableColumn="quantity" class="number">Qty <p-sortIcon field="quantity" /></th>
          <th pSortableColumn="area">Area <p-sortIcon field="area" /></th>
          <th pSortableColumn="chestLabel">Chest <p-sortIcon field="chestLabel" /></th>
          <th>Grid (X, Y)</th>
          @if (detail() === 'museum') { <th pSortableColumn="museumSet">Museum set <p-sortIcon field="museumSet" /></th> }
          @if (detail() === 'infusion') { <th pSortableColumn="variant">Infusion <p-sortIcon field="variant" /></th> }
        </tr>
      </ng-template>
      <ng-template #body let-row>
        <tr class="inventory-row" [style.height.px]="rowHeight">
          <td><span class="item-name">
            <mistria-item-icon [symbol]="row.symbol" [image]="icons().get(row.itemId)" />
            <span>{{ row.name }}</span>
          </span></td>
          <td class="number">{{ row.quantity }}</td>
          <td>{{ row.area }}</td>
          <td>{{ row.chestLabel }}</td>
          <td>
            <button pButton text size="small" class="grid-link" title="Open map"
              [attr.aria-label]="'Map for ' + row.name + ' at ' + row.position + ' in ' + row.area"
              (click)="openMap.emit(row)">{{ row.position }} <i class="pi pi-map" aria-hidden="true"></i></button>
          </td>
          @if (detail() === 'museum') { <td>{{ row.museumSet }}</td> }
          @if (detail() === 'infusion') { <td>{{ row.variant || '-' }}</td> }
        </tr>
      </ng-template>
      <ng-template #emptymessage><tr><td [attr.colspan]="detail() ? 6 : 5" class="empty-table">{{ empty() }}</td></tr></ng-template>
    </p-table>
  `,
})
export class InventoryTableComponent {
  readonly rows = input.required<ItemRow[]>();
  readonly icons = input.required<Map<string, string>>();
  readonly detail = input<'museum' | 'infusion'>();
  readonly empty = input('No items found.');
  readonly openMap = output<ItemRow>();
  readonly displayRows = computed(() => this.rows().slice());
  readonly rowHeight = 38;
  readonly trackRow = (_index: number, row: ItemRow) => row.key;
  private readonly table = viewChild<Table>('table');

  constructor() {
    effect(() => {
      this.rows();
      this.table()?.resetScrollTop();
    });
  }
}
