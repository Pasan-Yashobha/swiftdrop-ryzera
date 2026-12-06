import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from './core/auth/auth.service';
import { customerAuthGuard } from './core/guards/auth.guard';
import { ChatWidget } from './features/assistant/chat-widget';
import { CustomerFooter } from './layout/customer-footer';
import { CustomerHeader } from './layout/customer-header';

/** True when the deepest active route asks for a page that starts under the floating header (`data: { flush: true }`). */
function isFlush(root: ActivatedRouteSnapshot): boolean {
  let route: ActivatedRouteSnapshot | null = root;
  let flush = false;
  while (route) {
    if (route.data?.['flush'] === true) flush = true;
    route = route.firstChild;
  }
  return flush;
}

/** True when the active page is one only a signed-in customer may open (guarded by `customerAuthGuard`). */
function isSignedInPage(root: ActivatedRouteSnapshot): boolean {
  let route: ActivatedRouteSnapshot | null = root;
  while (route) {
    if (route.routeConfig?.canActivate?.includes(customerAuthGuard)) return true;
    route = route.firstChild;
  }
  return false;
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, CustomerHeader, CustomerFooter, ChatWidget],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  protected readonly year = new Date().getFullYear();

  /** Pages that open with a hero or a photo band sit flush under the header; the rest leave room for it. */
  protected readonly flush = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => isFlush(this.router.routerState.snapshot.root)),
    ),
    { initialValue: false },
  );

  /** The delivery assistant appears on the signed-in pages only, never on the landing, sign-in or public pages. */
  private readonly signedInPage = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => isSignedInPage(this.router.routerState.snapshot.root)),
    ),
    { initialValue: false },
  );
  protected readonly showAssistant = computed(
    () => this.signedInPage() && this.auth.isAuthenticated() && this.auth.isCustomer(),
  );
}
