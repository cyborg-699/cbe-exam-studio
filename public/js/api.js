const TOKEN_KEY = 'cbe_exam_studio_token';
export const apiUrl = (path) => `${String(window.CBE_API_BASE || '').replace(/\/$/, '')}${path.startsWith('/api') ? path : `/api${path}`}`;

export function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(token) { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); }

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (getToken()) headers.set('Authorization', `Bearer ${getToken()}`);
  const response = await fetch(apiUrl(path), {
    ...options, headers,
    body: options.body instanceof FormData ? options.body : (options.body === undefined ? undefined : JSON.stringify(options.body))
  });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status}).`);
  return data;
}

export async function login(email, password) {
  const data = await api('/auth/login', { method: 'POST', body: { email, password } });
  setToken(data.token); return data.user;
}
export async function registerExaminer(payload) {
  const data = await api('/auth/register', { method: 'POST', body: payload });
  setToken(data.token); return data.user;
}
export async function currentUser() {
  if (!getToken()) return null;
  try { return (await api('/auth/me')).user; } catch { setToken(''); return null; }
}
export function logout() { setToken(''); }
