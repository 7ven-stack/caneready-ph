const ADMIN_EMAILS = ['hawaiianphilippine@gmail.com'];

export function checkIsReadOnly(user) {
  if (!user) return true;
  const role = user.app_metadata?.role;
  if (role === 'readonly') return true;
  if (role === 'admin') return false;
  const email = (user.email || '').trim().toLowerCase();
  return !ADMIN_EMAILS.includes(email);
}
