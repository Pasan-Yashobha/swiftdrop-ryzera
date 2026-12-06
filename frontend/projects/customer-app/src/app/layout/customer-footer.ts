import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';

/** Dark footer with the links that exist, the one contact address and the giant faded wordmark. */
@Component({
  selector: 'app-customer-footer',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-footer.html',
  styleUrl: './customer-footer.css',
})
export class CustomerFooter {
  readonly year = input<number>(new Date().getFullYear());
  protected readonly isAuthenticated = inject(AuthService).isAuthenticated;
}
