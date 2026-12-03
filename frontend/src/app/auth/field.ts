import { Component, computed, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Icon } from '../shared/icon/icon';

/**
 * Labelled text, email or password input bound to a FormControl.
 * Errors appear after the field has been touched (blur) or the form was submitted, and are
 * announced through a polite live region. Password fields get a show/hide toggle.
 */
@Component({
  selector: 'app-field',
  imports: [ReactiveFormsModule, Icon],
  templateUrl: './field.html',
  styleUrl: './field.scss',
})
export class Field {
  readonly control = input.required<FormControl<string>>();
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly type = input<'text' | 'email' | 'password'>('text');
  readonly autocomplete = input.required<string>();
  readonly hint = input<string>();
  /** Error key -> message. The first matching error of the control is shown. */
  readonly messages = input<Record<string, string>>({});
  readonly submitted = input(false);

  protected readonly revealed = signal(false);
  protected readonly inputType = computed(() =>
    this.type() === 'password' && this.revealed() ? 'text' : this.type(),
  );

  protected error(): string | null {
    const c = this.control();
    if (!c.errors || !(c.touched || this.submitted())) return null;
    const key = Object.keys(c.errors)[0];
    return this.messages()[key] ?? 'This value is not valid.';
  }

  protected describedBy(): string {
    return [this.hint() ? this.fieldId() + '-hint' : '', this.fieldId() + '-error'].filter(Boolean).join(' ');
  }
}
