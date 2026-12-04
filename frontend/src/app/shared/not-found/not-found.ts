import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { BRAND_NAME } from '../brand';
import { Logo } from '../logo/logo';

/** Shown for any address that does not exist. */
@Component({
  selector: 'app-not-found',
  imports: [RouterLink, Logo],
  templateUrl: './not-found.html',
  styleUrl: './not-found.scss',
})
export class NotFound {
  protected readonly brand = BRAND_NAME;
  private readonly auth = inject(AuthService);
  protected readonly signedIn = this.auth.user;

  constructor() {
    this.auth.restore().subscribe(); // a hard reload on a bad address has not looked up the session yet
  }
}
