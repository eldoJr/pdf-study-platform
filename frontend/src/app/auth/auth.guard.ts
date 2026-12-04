import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './auth.service';

/**
 * Only signed-in users who have finished onboarding may enter the app. Everyone else is sent
 * where they can fix that: to sign in, or to the rest of the sign-up questions.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  return inject(AuthService)
    .restore()
    .pipe(
      map((user) => {
        if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
        return user.onboarded ? true : router.createUrlTree(['/welcome']);
      }),
    );
};

/** The sign-up questions are for signed-in users who are not done with them yet. */
export const welcomeGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AuthService)
    .restore()
    .pipe(
      map((user) => {
        if (!user) return router.createUrlTree(['/login']);
        return user.onboarded ? router.createUrlTree(['/dashboard']) : true;
      }),
    );
};

/** Sign-in and sign-up pages are for signed-out visitors; signed-in users go on to the app. */
export const guestGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AuthService)
    .restore()
    .pipe(map((user) => (user ? router.createUrlTree(['/dashboard']) : true)));
};
