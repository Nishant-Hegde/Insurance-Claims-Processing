export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;
export const BCRYPT_COST = 12;

export function getPasswordChecks(password, confirmPassword) {
  return [
    {
      id: "length",
      label: `At least ${MIN_PASSWORD_LENGTH} characters`,
      met: password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH,
    },
    {
      id: "upper",
      label: "At least one uppercase letter (A-Z)",
      met: /[A-Z]/.test(password),
    },
    {
      id: "lower",
      label: "At least one lowercase letter (a-z)",
      met: /[a-z]/.test(password),
    },
    {
      id: "digit",
      label: "At least one number (0-9)",
      met: /[0-9]/.test(password),
    },
    {
      id: "special",
      label: "At least one special character (e.g. !@#$%^&*)",
      met: /[^A-Za-z0-9\s]/.test(password),
    },
    {
      id: "noEdges",
      label: "No leading or trailing spaces",
      met: password.length > 0 && password.trim() === password && !/[\r\n]/.test(password),
    },
    ...(confirmPassword !== undefined
      ? [
          {
            id: "match",
            label: "Passwords match",
            met: password.length > 0 && password === confirmPassword,
          },
        ]
      : []),
  ];
}

export function validateNewPassword(password, confirmPassword, email) {
  if (typeof password !== "string" || typeof confirmPassword !== "string") {
    return { valid: false, error: "Enter and confirm your new password." };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { valid: false, error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters.` };
  }
  const checks = getPasswordChecks(password, confirmPassword);
  const failed = checks.find((c) => !c.met);
  if (failed) {
    return { valid: false, error: `Password requirement not met: ${failed.label}.` };
  }
  if (email && password.toLowerCase() === email.trim().toLowerCase()) {
    return { valid: false, error: "Password must not match your email address." };
  }
  return { valid: true, error: null };
}
