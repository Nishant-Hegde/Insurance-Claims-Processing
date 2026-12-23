export const MIN_PASSWORD_LENGTH: number;
export const MAX_PASSWORD_LENGTH: number;
export const BCRYPT_COST: number;

export interface PasswordCheck {
  id: string;
  label: string;
  met: boolean;
}

export function getPasswordChecks(password: string, confirmPassword?: string): PasswordCheck[];
export function validateNewPassword(
  password: string,
  confirmPassword: string,
  email?: string
): { valid: boolean; error: string | null };
