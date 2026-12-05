import { Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Icon, IconName } from '../icon/icon';

/**
 * A native modal that asks before something is deleted. The browser handles focus containment,
 * Esc and returning focus to the button that opened it. Cancel is focused first, the safe choice.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly icon = input<IconName>('trash');
  readonly confirmLabel = input('Delete');
  readonly busyLabel = input('Deleting…');
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly confirmed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  open(): void {
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  /** Esc must not dismiss the dialog while the request is running. */
  protected onCancel(event: Event): void {
    if (this.busy()) event.preventDefault();
  }
}
