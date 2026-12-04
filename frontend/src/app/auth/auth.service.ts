import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { catchError, finalize, Observable, of, tap } from 'rxjs';

export interface User {
  id: number;
  name: string;
  email: string;
  /** Chosen during onboarding; null until then. */
  username: string | null;
  /** False until the whole onboarding flow is finished. */
  onboarded: boolean;
}

export interface SignUpRequest {
  name: string;
  email: string;
  password: string;
}

export interface SignInRequest {
  email: string;
  password: string;
}

/**
 * Talks to the FastAPI auth endpoints. The session lives in an HttpOnly cookie, so the app
 * never handles the token itself; it only keeps the signed-in user for display.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private restored = false;

  readonly user = signal<User | null>(null);

  signUp(body: SignUpRequest): Observable<User> {
    return this.http.post<User>('/api/auth/signup', body).pipe(tap((u) => this.setUser(u)));
  }

  signIn(body: SignInRequest): Observable<User> {
    return this.http.post<User>('/api/auth/login', body).pipe(tap((u) => this.setUser(u)));
  }

  /** Looks up the current session once per page load; later calls reuse the result. */
  restore(): Observable<User | null> {
    if (this.restored) return of(this.user());
    return this.http.get<User>('/api/auth/me').pipe(
      catchError(() => of(null)),
      tap((u) => this.setUser(u)),
    );
  }

  updateName(name: string): Observable<User> {
    return this.http.patch<User>('/api/auth/me', { name }).pipe(tap((u) => this.setUser(u)));
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http.post<void>('/api/auth/password', { current_password: currentPassword, new_password: newPassword });
  }

  /** Permanently deletes the account and everything in it. */
  deleteAccount(password: string): Observable<void> {
    return this.http.post<void>('/api/auth/delete-account', { password }).pipe(finalize(() => this.clear()));
  }

  signOut(): Observable<void> {
    return this.http.post<void>('/api/auth/logout', {}).pipe(finalize(() => this.clear()));
  }

  /** Replace the signed-in user, for example after the profile changed. */
  update(user: User): void {
    this.setUser(user);
  }

  /** Forget the user locally (for example after the server reports an expired session). */
  clear(): void {
    this.setUser(null);
  }

  private setUser(user: User | null): void {
    this.user.set(user);
    this.restored = true;
  }
}
