import { node } from './ui.js';

export function mountHostLogin(panel, { request, role, signedIn, initialMode = 'login' }) {
  const section = node('section', '', panel);
  node('h2', 'Courtside account', section);
  const form = node('form', '', section);
  const emailLabel = node('label', 'Email address', form), email = node('input', '', emailLabel);
  email.type = 'email'; email.required = true; email.autocomplete = 'username'; email.maxLength = 254;
  const passwordLabel = node('label', 'Password', form), password = node('input', '', passwordLabel);
  password.type = 'password'; password.required = true; password.autocomplete = 'current-password'; password.maxLength = 128;
  const codeLabel = node('label', 'Verification code', form), code = node('input', '', codeLabel);
  code.inputMode = 'numeric'; code.autocomplete = 'one-time-code'; code.pattern = '[0-9]{6}'; code.maxLength = 6;
  const confirmLabel = node('label', 'Confirm password', form), confirm = node('input', '', confirmLabel);
  confirm.type = 'password'; confirm.autocomplete = 'new-password'; confirm.maxLength = 128;
  const help = node('p', '', form, 'muted');
  const message = node('p', '', form); message.setAttribute('role', 'status');
  const error = node('p', '', form); error.setAttribute('role', 'alert');
  const submit = node('button', 'Sign in', form, 'primary'); submit.type = 'submit';
  const actions = node('div', '', section, 'database-choice-actions');
  const setup = node('button', 'Sign up', actions), reset = node('button', 'Forgot password?', actions), back = node('button', 'Back to sign in', actions), resend = node('button', 'Request another code', actions);
  for (const button of [setup, reset, back, resend]) button.type = 'button';
  let mode = initialMode === 'setup' ? 'setup' : 'login', challengeId = null, busy = false;
  function render() {
    const completing = !!challengeId;
    passwordLabel.hidden = mode !== 'login' && !completing; password.required = !passwordLabel.hidden;
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    password.minLength = completing ? 15 : 0;
    confirmLabel.hidden = codeLabel.hidden = !completing; confirm.required = code.required = completing;
    email.readOnly = completing || busy;
    setup.hidden = reset.hidden = mode !== 'login'; back.hidden = mode === 'login'; resend.hidden = !completing;
    submit.textContent = mode === 'login' ? 'Sign in' : completing ? 'Verify email and save password' : mode === 'setup' ? 'Send account verification code' : 'Send password reset code';
    help.textContent = mode === 'login' ? 'Use your Courtside account password.' : completing ? 'Choose a password of 15–128 characters. The code expires after 10 minutes.' : mode === 'setup' ? 'Create an account to view player stats and game results. We’ll email you a verification code. Approved hosts can also manage games and tournaments.' : 'We’ll email a reset code to the address for your Courtside account.';
    for (const control of [submit, setup, reset, back, resend]) control.disabled = busy;
  }
  function changeMode(next) {
    mode = next; challengeId = null; password.value = confirm.value = code.value = ''; message.textContent = error.textContent = ''; render(); email.focus();
  }
  setup.onclick = () => changeMode('setup'); reset.onclick = () => changeMode('reset'); back.onclick = () => changeMode('login');
  resend.onclick = () => changeMode(mode);
  form.onsubmit = async event => {
    event.preventDefault(); if (busy) return; busy = true; error.textContent = ''; render();
    try {
      if (mode === 'login') {
        const result = await request('/api/accounts/login', { method: 'POST', body: { email: email.value, password: password.value, role } });
        password.value = ''; signedIn(result);
      } else if (!challengeId) {
        const result = await request('/api/accounts/request', { method: 'POST', body: { email: email.value, purpose: mode } });
        challengeId = result.challengeId; message.textContent = result.message; render(); code.focus();
      } else {
        if ([...password.value].length < 15 || [...password.value].length > 128) throw new Error('Use a password of 15–128 characters.');
        if (password.value !== confirm.value) throw new Error('Passwords do not match.');
        const result = await request('/api/accounts/complete', { method: 'POST', body: { challengeId, code: code.value, password: password.value } });
        changeMode('login'); message.textContent = result.message; password.focus();
      }
    } catch (e) {
      error.textContent = e.message;
      if (mode === 'login') { password.value = ''; password.focus(); }
      else if (challengeId) { code.value = ''; code.focus(); }
    } finally { busy = false; render(); }
  };
  render();
}
