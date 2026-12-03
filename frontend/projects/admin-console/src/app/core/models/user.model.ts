import { UserRole } from './auth.model';

/** Every role Identity knows, in the order the admin screens list them. */
export const USER_ROLES: readonly UserRole[] = [
  'CUSTOMER',
  'MERCHANT',
  'COURIER',
  'DISPATCHER',
  'ADMIN',
];

/** One account as Identity shows it to administrators (GET /admin/users). */
export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: UserRole;
}

export interface UserFilters {
  role?: UserRole | null;
  /** Matches the name or email. */
  search?: string | null;
}

export interface UserQuery extends UserFilters {
  page: number;
  size: number;
}
