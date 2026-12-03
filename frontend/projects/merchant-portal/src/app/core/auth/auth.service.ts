import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, map, Observable, of, share, throwError } from 'rxjs';
import { isAppError } from '../http/app-error';
import { AuthSession, AuthUser, LoginRequest, SignupRequest } from '../models/auth.model';
import { AuthApiService } from './auth-api.service';
import {
  clearStoredSession,
  readStoredSession,
  StoredSession,
  writeStoredSession,
} from './stored-session';

export interface LogoutOptions {
  /** Set when the session ended because the server stopped accepting it, so the login page can say so. */
  expired?: boolean;
}

/** Holds the signed-in user and tokens (signals) and owns login, signup, refresh and logout. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(AuthApiService);
  private readonly router = inject(Router);

  private readonly session = signal<StoredSession | null>(readStoredSession());
  private refreshInFlight: Observable<string | null> | null = null;

  readonly user = computed<AuthUser | null>(() => this.session()?.user ?? null);
  readonly token = computed(() => this.session()?.accessToken ?? null);
  readonly role = computed(() => this.user()?.role ?? null);
  readonly isAuthenticated = computed(() => this.session() !== null);
  readonly isMerchant = computed(() => this.role() === 'MERCHANT');

  login(credentials: LoginRequest): Observable<AuthUser> {
    return this.api.login(credentials).pipe(map((session) => this.startSession(session)));
  }

  signup(request: SignupRequest): Observable<AuthUser> {
    return this.api.signup(request).pipe(map((session) => this.startSession(session)));
  }

  devLogin(subject: string): Observable<AuthUser> {
    return this.api.devLogin(subject).pipe(map((session) => this.startSession(session)));
  }

  /**
   * Called once at app startup. If there is no in-memory session but the Identity service
   * previously set a refreshToken HttpOnly cookie (e.g. after a Google OAuth redirect), this
   * exchanges that cookie for a fresh access token and hydrates the session signal.
   * Always resolves — a failed refresh simply leaves the session null.
   */
  hydrateFromCookie(): Observable<boolean> {
    if (this.session()) {
      return of(true);
    }
    return this.api.refreshFromCookie().pipe(
      map((session) => {
        this.startSession(session);
        return true;
      }),
      catchError(() => of(false)),
    );
  }

  /**
   * Exchanges the refresh token for a new access token. Concurrent callers share one request.
   * Emits null when the session cannot be renewed (no refresh token, or Identity rejected it);
   * transient failures (network, 5xx) are rethrown so a blip does not sign the user out.
   */
  refresh(): Observable<string | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }
    const refreshToken = this.session()?.refreshToken;
    if (!refreshToken) {
      return of(null);
    }
    this.refreshInFlight = this.api.refresh(refreshToken).pipe(
      map((session) => {
        this.startSession(session);
        return session.accessToken;
      }),
      catchError((error: unknown) =>
        isAppError(error) && (error.status === 0 || error.isServerError)
          ? throwError(() => error)
          : of(null),
      ),
      finalize(() => (this.refreshInFlight = null)),
      share(),
    );
    return this.refreshInFlight;
  }

  /**
   * Ends the session on the server first (revokes the refresh token family and clears the refresh cookie, so a
   * reload cannot sign the user straight back in), then clears the client state. The local sign-out happens even
   * when the call fails, so the user is never stuck signed in.
   */
  logout(options: LogoutOptions = {}): void {
    const returnUrl = this.router.url;
    this.api
      .logout(this.session()?.refreshToken ?? null)
      .pipe(
        catchError(() => of(undefined)),
        finalize(() => {
          this.session.set(null);
          clearStoredSession();
          void this.router.navigate(
            ['/login'],
            options.expired ? { queryParams: { reason: 'expired', returnUrl } } : undefined,
          );
        }),
      )
      .subscribe();
  }

  private startSession(session: AuthSession): AuthUser {
    const stored: StoredSession = {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken ?? null,
      user: session.user,
    };
    this.session.set(stored);
    writeStoredSession(stored);
    return session.user;
  }
}
