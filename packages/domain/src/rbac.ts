/** Roles and permissions (ADR-011 amended, D-28, D-29). Checked in the backend on every request. */
export const ROLES = [
  'startup_owner',
  'startup_member',
  'investor',
  'investor_team',
  'accelerator_admin',
  'accelerator_member',
  'reviewer',
  'finance',
  'admin',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'startup.manage',
  'startup.edit_profile',
  'startup.view_own',
  'startup.consent',
  'readiness.purchase',
  'readiness.upload',
  'readiness.view_assigned',
  'readiness.set_result',
  'readiness.view_all',
  'deal.report',
  'deal.confirm_as_investor',
  'deal.resolve_dispute',
  'investor.manage_criteria',
  'intro.respond',
  'intro.view_own',
  'intro.update_progress',
  'match.run',
  'org.manage',
  'org.view_cohort',
  'invoice.issue',
  'invoice.mark_paid',
  'invoice.cancel',
  'invoice.view',
  'billing.reconcile',
  'verification.manage',
  'reviewer.manage',
  'audit.view',
  'reports.view',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, readonly Permission[]> = {
  startup_owner: [
    'startup.manage', 'startup.edit_profile', 'startup.view_own', 'startup.consent',
    'readiness.purchase', 'readiness.upload', 'deal.report', 'intro.view_own', 'intro.update_progress',
  ],
  startup_member: ['startup.edit_profile', 'startup.view_own', 'intro.view_own'],
  investor: ['investor.manage_criteria', 'intro.respond', 'intro.view_own', 'intro.update_progress', 'deal.confirm_as_investor'],
  investor_team: ['intro.respond', 'intro.view_own', 'intro.update_progress'],
  accelerator_admin: ['org.manage', 'org.view_cohort', 'invoice.view'],
  accelerator_member: ['org.view_cohort'],
  reviewer: ['readiness.view_assigned', 'readiness.set_result'],
  // Finance handles money only: no matches, no reviews.
  finance: ['invoice.issue', 'invoice.mark_paid', 'invoice.cancel', 'invoice.view', 'billing.reconcile', 'audit.view'],
  // Admin runs operations but cannot set payment status (needs finance).
  admin: [
    'readiness.view_all', 'readiness.set_result', 'deal.resolve_dispute', 'match.run', 'verification.manage',
    'reviewer.manage', 'audit.view', 'reports.view', 'invoice.view', 'intro.update_progress',
  ],
};

export const TWO_FACTOR_REQUIRED: readonly Role[] = ['investor', 'investor_team', 'reviewer', 'finance', 'admin'];

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  return new Set(roles.flatMap((r) => MATRIX[r] ?? []));
}

export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => (MATRIX[r] ?? []).includes(permission));
}

export function requiresTwoFactor(roles: readonly Role[]): boolean {
  return roles.some((r) => TWO_FACTOR_REQUIRED.includes(r));
}
