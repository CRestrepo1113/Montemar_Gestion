export type UserRole = "admin" | "branch_manager";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  branchId: string | null;
  active: boolean;
  createdAt: string | null;
}

export type AuthStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "inactive"
  | "config_error";
