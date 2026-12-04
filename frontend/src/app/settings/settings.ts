import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { Field } from '../auth/field';
import { DocumentsService } from '../documents/documents.service';
import { Icon } from '../shared/icon/icon';

/** At least one letter and one number, like on sign-up. */
function letterAndNumber(control: AbstractControl<string>): ValidationErrors | null {
  const v = control.value ?? '';
  return /[A-Za-z]/.test(v) && /\d/.test(v) ? null : { complexity: true };
}

@Component({
  selector: 'app-settings',
  imports: [ReactiveFormsModule, Field, Icon],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class Settings {
  private readonly auth = inject(AuthService);
  private readonly docs = inject(DocumentsService);
  private readonly router = inject(Router);
  private readonly deleteDialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');

  protected readonly user = this.auth.user;
  protected readonly initials = computed(() =>
    (this.user()?.name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join(''),
  );

  // ---- profile ----
  protected readonly profile = new FormGroup({
    name: new FormControl(this.user()?.name ?? '', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
  });
  protected readonly profileSubmitted = signal(false);
  protected readonly profileSaving = signal(false);
  protected readonly profileMessage = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly nameMessages = { required: 'Enter your name.', maxlength: 'Use 100 characters or fewer.' };
  private readonly nameValue = toSignal(this.profile.controls.name.valueChanges, { initialValue: this.profile.controls.name.value });
  protected readonly nameChanged = computed(() => this.nameValue().trim() !== (this.user()?.name ?? ''));

  // ---- password ----
  protected readonly password = new FormGroup({
    current: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    next: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(8), Validators.maxLength(128), letterAndNumber] }),
  });
  protected readonly passwordSubmitted = signal(false);
  protected readonly passwordSaving = signal(false);
  protected readonly passwordMessage = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly currentMessages = { required: 'Enter your current password.', wrong: 'That is not your current password.' };
  protected readonly nextMessages = {
    required: 'Choose a new password.',
    minlength: 'Use at least 8 characters.',
    maxlength: 'Use 128 characters or fewer.',
    complexity: 'Include at least one letter and one number.',
  };

  // ---- delete account ----
  protected readonly confirmPassword = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  protected readonly deleteSubmitted = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly confirmMessages = { required: 'Enter your password to confirm.', wrong: 'That password is not correct.' };

  protected saveProfile(): void {
    this.profileSubmitted.set(true);
    this.profileMessage.set(null);
    this.profile.markAllAsTouched();
    if (this.profile.invalid) return;
    this.profileSaving.set(true);
    this.auth.updateName(this.profile.controls.name.value.trim()).subscribe({
      next: (u) => {
        this.profileSaving.set(false);
        this.profile.controls.name.setValue(u.name);
        this.profileMessage.set({ ok: true, text: 'Your name was updated.' });
      },
      error: () => {
        this.profileSaving.set(false);
        this.profileMessage.set({ ok: false, text: 'We could not save your name. Please try again.' });
      },
    });
  }

  protected savePassword(): void {
    this.passwordSubmitted.set(true);
    this.passwordMessage.set(null);
    this.password.markAllAsTouched();
    if (this.password.invalid) {
      document.getElementById(this.password.controls.current.invalid ? 'settings-current' : 'settings-new')?.focus();
      return;
    }
    this.passwordSaving.set(true);
    const { current, next } = this.password.getRawValue();
    this.auth.changePassword(current, next).subscribe({
      next: () => {
        this.passwordSaving.set(false);
        this.password.reset({ current: '', next: '' });
        this.passwordSubmitted.set(false);
        this.passwordMessage.set({ ok: true, text: 'Your password was changed.' });
      },
      error: (err: HttpErrorResponse) => {
        this.passwordSaving.set(false);
        if (err.status === 400) {
          this.password.controls.current.setErrors({ wrong: true });
          document.getElementById('settings-current')?.focus();
        } else {
          this.passwordMessage.set({ ok: false, text: 'We could not change your password. Please try again.' });
        }
      },
    });
  }

  protected openDelete(): void {
    this.confirmPassword.reset('');
    this.deleteSubmitted.set(false);
    this.deleteError.set(null);
    this.deleteDialog().nativeElement.showModal();
  }

  protected closeDelete(): void {
    this.deleteDialog().nativeElement.close();
  }

  protected onCancel(event: Event): void {
    if (this.deleting()) event.preventDefault();
  }

  protected deleteAccount(): void {
    this.deleteSubmitted.set(true);
    this.deleteError.set(null);
    this.confirmPassword.markAsTouched();
    if (this.confirmPassword.invalid) return;
    this.deleting.set(true);
    this.auth.deleteAccount(this.confirmPassword.value).subscribe({
      next: () => {
        this.deleting.set(false);
        this.docs.reset();
        this.closeDelete();
        void this.router.navigateByUrl('/');
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        if (err.status === 400) this.confirmPassword.setErrors({ wrong: true });
        else this.deleteError.set('We could not delete your account. Please try again.');
      },
    });
  }
}
