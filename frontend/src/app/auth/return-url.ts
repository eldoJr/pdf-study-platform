import { ActivatedRoute } from '@angular/router';

/**
 * Where to go after signing in. Only same-site paths are accepted, so a crafted
 * `?returnUrl=https://evil.example` link cannot redirect users off the app.
 */
export function safeReturnUrl(route: ActivatedRoute, fallback = '/dashboard'): string {
  const url = route.snapshot.queryParamMap.get('returnUrl');
  return url && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\') ? url : fallback;
}
