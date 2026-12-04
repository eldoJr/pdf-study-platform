import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { User } from '../auth/auth.service';

export interface Choice {
  id: string;
  label: string;
  hint?: string;
}

export interface OnboardingOptions {
  subjects: Choice[];
  goals: Choice[];
  frequencies: Choice[];
  max_subjects: number;
}

export interface Profile {
  username: string | null;
  date_of_birth: string | null;
  /** null = not asked yet, [] = skipped. */
  subjects: string[] | null;
  goal: string | null;
  study_frequency: string | null;
  onboarded: boolean;
}

export type ProfilePatch = Partial<{
  username: string;
  date_of_birth: string;
  subjects: string[];
  goal: string;
  study_frequency: string;
  complete: boolean;
}>;

export interface UsernameCheck {
  available: boolean;
  reason: 'invalid' | 'reserved' | 'taken' | null;
  message: string | null;
}

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly http = inject(HttpClient);

  options(): Observable<OnboardingOptions> {
    return this.http.get<OnboardingOptions>('/api/profile/options');
  }
  profile(): Observable<Profile> {
    return this.http.get<Profile>('/api/profile');
  }
  save(patch: ProfilePatch): Observable<User> {
    return this.http.patch<User>('/api/profile', patch);
  }
  usernameAvailable(username: string): Observable<UsernameCheck> {
    return this.http.get<UsernameCheck>('/api/profile/username-available', { params: { username } });
  }
  /** Other people per subject, only where enough have chosen it to be shown. */
  peers(): Observable<Record<string, number>> {
    return this.http.get<Record<string, number>>('/api/profile/peers');
  }
}
