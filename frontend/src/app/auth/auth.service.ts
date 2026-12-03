import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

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
 * Talks to the FastAPI backend. Expected contract (not implemented server-side yet):
 *   POST /api/auth/signup  { name, email, password } -> 201, or 409 when the email is taken, 422 on invalid input
 *   POST /api/auth/login   { email, password }       -> 200, or 401 on bad credentials
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  signUp(body: SignUpRequest) {
    return this.http.post<void>('/api/auth/signup', body);
  }

  signIn(body: SignInRequest) {
    return this.http.post<void>('/api/auth/login', body);
  }
}
