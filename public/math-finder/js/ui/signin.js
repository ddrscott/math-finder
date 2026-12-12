// "Save your progress": the account card on the home and album pages, and the
// sign-in dialog (Google, or a code by email).

import { h, clear } from '../dom.js';
import { modal } from './parts.js';
import { toast } from './fx.js';
import { account, onAccount, sendCode, verifyCode, signOut, googleHref } from '../account.js';

export function accountCard() {
  const el = h('section', { class: 'card stack account-card' });
  const draw = () => {
    const { user, loaded } = account();
    clear(el);
    if (user) {
      el.append(
        h('b', { class: 'account-title' }, '☁️ Progress saved'),
        h('span', { class: 'muted small' }, 'Signed in as ', h('b', null, user.email), '. Your album and best times follow you to any device you sign in on.'),
        h('div', null, h('button', { class: 'btn sm', type: 'button', onclick: async () => { await signOut(); toast('Signed out. This device keeps its own stickers.'); } }, 'Sign out')));
    } else {
      el.append(
        h('b', { class: 'account-title' }, '💾 Save your progress'),
        h('span', { class: 'muted small' }, 'Your stickers are saved on this device. Sign in to keep them safe and play on any device. (Kids: ask a grown-up!)'),
        h('div', null, h('button', { class: 'btn primary sm', type: 'button', disabled: !loaded, onclick: openSignIn }, 'Sign in')));
    }
  };
  draw();
  // redraw while on the page; drop the listener once the card has left it
  const off = onAccount(() => {
    if (el.isConnected) { el.dataset.mounted = '1'; draw(); } else if (el.dataset.mounted) off();
  });
  return el;
}

export function openSignIn() {
  const { google } = account();
  const body = h('div', { class: 'stack' });
  const m = modal(body);
  let email = '';

  const err = h('p', { class: 'form-error', role: 'alert' });
  const fail = (msg) => { err.textContent = msg || ''; };

  function askEmail() {
    const inp = h('input', { class: 'input', type: 'email', value: email, placeholder: 'you@example.com', 'aria-label': 'Email', autocomplete: 'email', enterkeyhint: 'send', required: true });
    const btn = h('button', { class: 'btn primary big wide', type: 'submit' }, 'Email me a code');
    const form = h('form', { class: 'stack' }, inp, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      fail('');
      btn.disabled = true; btn.textContent = 'Sending…';
      const res = await sendCode(inp.value);
      btn.disabled = false; btn.textContent = 'Email me a code';
      if (res.error) return fail(res.error);
      email = inp.value.trim().toLowerCase();
      askCode(res.devCode);
    });
    clear(body).append(
      h('h2', null, 'Save your progress'),
      h('p', { class: 'muted', style: { margin: 0 } }, 'Sign in to keep your album and best times safe, and pick up on any device.'),
      google ? h('a', { class: 'btn big wide google', href: googleHref() }, h('span', { class: 'g', 'aria-hidden': 'true' }, 'G'), 'Continue with Google') : null,
      google ? h('div', { class: 'or' }, 'or') : null,
      form, err,
      h('p', { class: 'muted small', style: { margin: 0 } }, 'No password. We only use your email to sign you in.'));
    setTimeout(() => inp.focus(), 50);
  }

  function askCode(devCode) {
    const inp = h('input', { class: 'input code', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, placeholder: '123456', 'aria-label': '6-digit code', autocomplete: 'one-time-code', enterkeyhint: 'go', value: devCode || '' });
    const btn = h('button', { class: 'btn primary big wide', type: 'submit' }, 'Sign in');
    const form = h('form', { class: 'stack' }, inp, btn);
    const submit = async () => {
      fail('');
      btn.disabled = true;
      const res = await verifyCode(email, inp.value.replace(/\D/g, ''));
      btn.disabled = false;
      if (res.error) return fail(res.error);
      m.close();
      toast('Signed in! Your album is saved.');
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    inp.addEventListener('input', () => { if (inp.value.replace(/\D/g, '').length === 6) submit(); });
    clear(body).append(
      h('h2', null, 'Check your email'),
      h('p', { class: 'muted', style: { margin: 0 } }, 'We sent a 6-digit code to ', h('b', null, email), '. Type it here, or tap the link in the email.'),
      form, err,
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { fail(''); askEmail(); } }, 'Use a different email'));
    setTimeout(() => inp.focus(), 50);
  }

  askEmail();
}
