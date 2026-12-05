import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { Icon } from '../shared/icon/icon';
import { Folder } from './folders.service';

/** A native modal that lists folders so a document can be filed, or taken out of its folder. */
@Component({
  selector: 'app-move-dialog',
  imports: [Icon],
  templateUrl: './move-dialog.html',
  styleUrl: './move-dialog.scss',
})
export class MoveDialog {
  readonly folders = input.required<Folder[]>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  /** Emits the chosen folder id, or null for "no folder". */
  readonly chosen = output<number | null>();
  readonly newFolder = output<void>();

  protected readonly title = signal('');
  protected readonly selected = signal<number | null>(null);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  open(title: string, current: number | null): void {
    this.title.set(title);
    this.selected.set(current);
    this.dialog().nativeElement.showModal();
  }

  select(id: number | null): void {
    this.selected.set(id);
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected onCancel(event: Event): void {
    if (this.busy()) event.preventDefault();
  }
}
