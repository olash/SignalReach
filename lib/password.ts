/** The password rule, matching Supabase Auth's settings (10+ characters, letters and digits). */
export const PASSWORD_HINT = 'At least 10 characters, with a letter and a number.';

export function passwordProblem(password: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters for your password.';
  if (password.length > 72) return 'Use at most 72 characters for your password.';
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) return 'Use at least one letter and one number in your password.';
  return null;
}
