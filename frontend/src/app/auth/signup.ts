import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { AuthLayout } from './auth-layout';
import { AuthService } from './auth.service';
import { Field } from './field';
import { safeReturnUrl } from './return-url';

/** Requires at least one letter and one number. */
function letterAndNumber(control: AbstractControl<string>): ValidationErrors | null {
  const v = control.value ?? '';
  return /[A-Za-z]/.test(v) && /\d/.test(v) ? null : { complexity: true };
}

@Component({
  selector: 'app-signup',
  imports: [ReactiveFormsModule, RouterLink, AuthLayout, Field, Icon],
  templateUrl: './signup.html',
  styleUrl: './signup.scss',
})
export class Signup {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(8), Validators.maxLength(128), letterAndNumber],
    }),
  });

  protected readonly submitted = signal(false);
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly nameMessages = {
    required: 'Enter your name.',
    maxlength: 'Use 100 characters or fewer.',
  };
  protected readonly emailMessages = {
    required: 'Enter your email address.',
    email: 'Enter a valid email address, like name@example.com.',
    taken: 'An account with this email already exists. Try signing in.',
  };
  protected readonly passwordMessages = {
    required: 'Create a password.',
    minlength: 'Use at least 8 characters.',
    maxlength: 'Use 128 characters or fewer.',
    complexity: 'Include at least one letter and one number.',
  };

  private readonly passwordValue = toSignal(this.form.controls.password.valueChanges, { initialValue: '' });

  /** Live checklist shown under the password field (state is shown by icon and text, not color alone). */
  protected rules() {
    const v = this.passwordValue();
    return [
      { label: 'At least 8 characters', met: v.length >= 8 },
      { label: 'One letter', met: /[A-Za-z]/.test(v) },
      { label: 'One number', met: /\d/.test(v) },
    ];
  }

  protected onSubmit(): void {
    this.submitted.set(true);
    this.serverError.set(null);
    this.form.markAllAsTouched();

    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }

    this.submitting.set(true);
    this.auth.signUp(this.form.getRawValue()).subscribe({
      next: () => this.router.navigateByUrl(safeReturnUrl(this.route)),
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        if (err.status === 409) {
          this.form.controls.email.setErrors({ taken: true });
          this.focusFirstInvalid();
        } else if (err.status === 422) {
          this.serverError.set('Some details were not accepted. Check the fields and try again.');
        } else if (err.status === 0 || err.status >= 502) {
          this.serverError.set('We could not reach the server. Check your connection and try again.');
        } else {
          this.serverError.set('Something went wrong while creating your account. Please try again.');
        }
      },
    });
  }

  private focusFirstInvalid(): void {
    const first = (['name', 'email', 'password'] as const).find((k) => this.form.controls[k].invalid);
    if (first) document.getElementById('signup-' + first)?.focus();
  }
}
