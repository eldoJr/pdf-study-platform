import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { Icon } from '../shared/icon/icon';

/** A native modal with one text field, used to create or rename a folder. The parent runs the request. */
@Component({
  selector: 'app-folder-dialog',
  imports: [Icon],
  templateUrl: './folder-dialog.html',
  styleUrl: './folder-dialog.scss',
})
export class FolderDialog {
  readonly heading = input.required<string>();
  readonly submitLabel = input('Save');
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly submitted = output<string>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('name');
  protected readonly empty = signal(false);

  open(initial = ''): void {
    this.empty.set(false);
    this.field().nativeElement.value = initial;
    this.dialog().nativeElement.showModal();
    this.field().nativeElement.select();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const name = this.field().nativeElement.value.trim();
    this.empty.set(!name);
    if (name) this.submitted.emit(name);
    else this.field().nativeElement.focus();
  }

  protected onCancel(event: Event): void {
    if (this.busy()) event.preventDefault();
  }
}
