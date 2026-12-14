export const visitorStorageKey = 'social-nav-visitor';

export function readVisitor() {
  try {
    const visitor = JSON.parse(localStorage.getItem(visitorStorageKey));
    return typeof visitor?.name === 'string' && typeof visitor?.token === 'string' ? visitor : null;
  } catch {
    return null;
  }
}
