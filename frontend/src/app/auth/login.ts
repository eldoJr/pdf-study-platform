import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { AuthLayout } from './auth-layout';
import { AuthService } from './auth.service';
import { Field } from './field';
import { safeReturnUrl } from './return-url';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, AuthLayout, Field, Icon],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly submitted = signal(false);
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly emailMessages = {
    required: 'Enter your email address.',
    email: 'Enter a valid email address, like name@example.com.',
  };
  protected readonly passwordMessages = { required: 'Enter your password.' };

  protected onSubmit(): void {
    this.submitted.set(true);
    this.serverError.set(null);
    this.form.markAllAsTouched();

    if (this.form.invalid) {
      const first = (['email', 'password'] as const).find((k) => this.form.controls[k].invalid);
      if (first) document.getElementById('login-' + first)?.focus();
      return;
    }

    this.submitting.set(true);
    this.auth.signIn(this.form.getRawValue()).subscribe({
      next: () => this.router.navigateByUrl(safeReturnUrl(this.route)),
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        this.serverError.set(
          err.status === 401
            ? 'The email or password is incorrect.'
            : err.status === 0 || err.status >= 502
              ? 'We could not reach the server. Check your connection and try again.'
              : 'Something went wrong while signing you in. Please try again.',
        );
      },
    });
  }
}
