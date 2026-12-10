import type { AdminAccessSummary, AdminScopeContext } from '../types/auth.types.js';
import { currentAdminContext, currentUser, linkedAccounts, onAuthChange, setAuthState } from './api.service.js';

const ACTIVE_SCOPE_STORAGE_KEY = 'boardstack_admin_active_scope';

type ScopeListener = (scope: AdminScopeContext | null) => void;

class AdminContextService {
  private activeScopeCode = '';
  private listeners = new Set<ScopeListener>();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.activeScopeCode = localStorage.getItem(ACTIVE_SCOPE_STORAGE_KEY) || '';
      } catch {}
    }

    onAuthChange((_user, _accounts, ctx) => {
      this.syncActiveScope(ctx);
    });
  }

  private syncActiveScope(ctx: AdminAccessSummary | null): void {
    const scopes = ctx?.accessibleScopes || [];
    if (scopes.length === 0) {
      this.activeScopeCode = '';
      this.notify(null);
      return;
    }

    const found = scopes.find((s) => s.code === this.activeScopeCode);
    const chosen = found || scopes[0];
    this.activeScopeCode = chosen.code;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_SCOPE_STORAGE_KEY, chosen.code);
      } catch {}
    }
    this.notify(chosen);
  }

  private notify(scope: AdminScopeContext | null): void {
    for (const listener of this.listeners) {
      try {
        listener(scope);
      } catch {}
    }
  }

  public getSummary(): AdminAccessSummary | null {
    return currentAdminContext;
  }

  public getAccessibleScopes(): AdminScopeContext[] {
    return currentAdminContext?.accessibleScopes || [];
  }

  public getActiveScope(): AdminScopeContext | null {
    const scopes = this.getAccessibleScopes();
    if (scopes.length === 0) return null;
    const found = scopes.find((s) => s.code === this.activeScopeCode);
    if (found) return found;
    this.activeScopeCode = scopes[0].code;
    return scopes[0];
  }

  public setActiveScope(code: string): AdminScopeContext | null {
    const scopes = this.getAccessibleScopes();
    const target = scopes.find((s) => s.code === code) || scopes[0] || null;
    if (!target) {
      this.activeScopeCode = '';
      this.notify(null);
      return null;
    }

    this.activeScopeCode = target.code;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_SCOPE_STORAGE_KEY, target.code);
      } catch {}
    }
    this.notify(target);
    return target;
  }

  public updateAdminContext(nextContext: AdminAccessSummary): void {
    setAuthState(currentUser, linkedAccounts, nextContext);
  }

  public onScopeChange(listener: ScopeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

const adminContextService = new AdminContextService();

export {
  AdminContextService,
  adminContextService
};
