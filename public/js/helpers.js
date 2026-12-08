export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = (value) => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
export const initials = (value = '') => String(value).split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || 'EX';
export const statusBadge = (status) => {
  const map = {
    pending_payment: ['Pending payment', 'warning'], ready_for_approval: ['Ready to approve', 'info'],
    approved: ['Approved', 'success'], rejected: ['Rejected', 'danger'], completed: ['Completed', 'success'],
    open: ['Open', 'info'], active: ['Active', 'success'], submitted: ['Submitted for judging', 'warning'], hidden: ['Hidden', 'danger']
  };
  const [label, cls] = map[status] || [status || 'Unknown', ''];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
};
export function toast(message, type = 'success') {
  const stack = $('#toastStack'); if (!stack) return;
  const item = document.createElement('div'); item.className = `toast ${type}`; item.textContent = message; stack.append(item);
  setTimeout(() => item.remove(), 4200);
}
export function formDataObject(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  for (const key of Object.keys(data)) if (typeof data[key] === 'string') data[key] = data[key].trim();
  return data;
}
export function loadingButton(button, loadingText = 'Working…') {
  const old = button.innerHTML; button.disabled = true; button.innerHTML = `<span class="spinner" style="width:13px;height:13px;border-width:2px"></span> ${loadingText}`;
  return () => { button.disabled = false; button.innerHTML = old; };
}
