import { Injectable, signal } from '@angular/core';

export type Institution = {
  id: string;
  name: string;
  type: 'SCHOOL' | 'COLLEGE';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED';
};
export type Account = {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'APPLICANT' | 'INSTITUTION';
  isActive: boolean;
  institution: Institution | null;
};
export type Page<T> = { items: T[]; hasMore: boolean };
type Session = { user: Account; accessToken: string };

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

@Injectable({ providedIn: 'root' })
export class Api {
  readonly user = signal<Account | null>(null);
  private accessToken: string | null = null;
  private refreshing?: Promise<boolean>;

  private setSession(session: Session | null) {
    this.user.set(session?.user ?? null);
    this.accessToken = session?.accessToken ?? null;
  }

  async login(input: unknown) {
    this.setSession(await this.request<Session>('/auth/login', { method: 'POST', body: input, auth: false }));
  }

  async logout() {
    await this.request('/auth/logout', { method: 'POST', auth: false });
    this.setSession(null);
  }

  async loadAccount() {
    const result = await this.request<{ user: Account }>('/auth/me');
    this.user.set(result.user);
  }

  restore(): Promise<boolean> {
    if (!this.refreshing) {
      const refresh = async () => {
        try {
          const session = await this.request<Session>('/auth/refresh', { method: 'POST', auth: false });
          this.setSession(session);
          return true;
        } catch {
          this.setSession(null);
          return false;
        }
      };
      this.refreshing = (navigator.locks ? navigator.locks.request('admissions-refresh', refresh) : refresh())
        .finally(() => { this.refreshing = undefined; });
    }
    return this.refreshing;
  }

  async request<T>(path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
    const auth = options.auth ?? true;
    const run = async () => {
      const headers = new Headers();
      if (auth && this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
      const multipart = options.body instanceof FormData;
      if (options.body !== undefined && !multipart) headers.set('Content-Type', 'application/json');
      return fetch('/api' + path, {
        method: options.method, headers, credentials: 'same-origin',
        body: multipart ? options.body as FormData : options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    };
    const usedToken = this.accessToken;
    let response = await run();
    if (response.status === 401 && auth && (this.accessToken !== usedToken || await this.restore())) {
      response = await run();
    }
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new ApiError(response.status, result?.error ?? 'The request could not be completed.');
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  async download(path: string, filename: string) {
    if (!this.accessToken && !await this.restore()) throw new ApiError(401, 'Please sign in.');
    const run = () => fetch('/api' + path, { headers: { Authorization: `Bearer ${this.accessToken}` } });
    let response = await run();
    if (response.status === 401 && await this.restore()) response = await run();
    if (!response.ok) throw new ApiError(response.status, 'Could not download this document.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function formValues(event: SubmitEvent) {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget as HTMLFormElement));
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}
