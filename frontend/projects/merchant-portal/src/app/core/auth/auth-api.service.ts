import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '../config/app-config';
import { AuthSession, DevTokenResponse, LoginRequest, SignupRequest } from '../models/auth.model';

/**
 * Adapter for the Identity service (member 2). Its endpoints are ASSUMED in CONTRACT section 10, so
 * everything that depends on their shape lives in this one class.
 */
@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  login(request: LoginRequest): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${this.base}/auth/login`, request);
  }

  signup(request: SignupRequest): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${this.base}/auth/signup`, request);
  }

  forgotPassword(email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/auth/forgot-password`, { email });
  }

  resetPassword(token: string, newPassword: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/auth/reset-password`, { token, newPassword });
  }

  refresh(refreshToken: string): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${this.base}/auth/refresh`, { refreshToken });
  }

  /**
   * Attempts to restore a session using the HttpOnly refreshToken cookie set by the backend
   * after a Google OAuth redirect. Sends an empty body so the server reads the cookie directly.
   */
  refreshFromCookie(): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${this.base}/auth/refresh`, {}, { withCredentials: true });
  }

  /**
   * Ends the session on the server: Identity revokes the refresh token family and clears the HttpOnly
   * refreshToken cookie. The token is sent in the body when the client holds one; otherwise Identity reads
   * the cookie.
   */
  logout(refreshToken: string | null): Observable<void> {
    return this.http.post<void>(
      `${this.base}/auth/logout`,
      refreshToken ? { refreshToken } : {},
      { withCredentials: true },
    );
  }

  /**
   * Development-only sign-in against merchant-service's dev token endpoint, for working on the portal
   * before Identity exists. The session it returns cannot be refreshed.
   */
  devLogin(subject: string): Observable<AuthSession> {
    return this.http
      .post<DevTokenResponse>(`${this.base}/dev/tokens`, { sub: subject, role: 'MERCHANT' })
      .pipe(
        map((token) => ({
          accessToken: token.accessToken,
          refreshToken: null,
          expiresIn: token.expiresIn,
          user: {
            id: subject,
            email: '',
            fullName: `Dev merchant (${subject})`,
            role: 'MERCHANT' as const,
          },
        })),
      );
  }

  /** True for calls that must not carry a bearer token or trigger a token refresh. */
  isAuthUrl(url: string): boolean {
    return url.startsWith(`${this.base}/auth/`) || url === `${this.base}/dev/tokens`;
  }
}
