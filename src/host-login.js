import { node } from './ui.js';

export function mountHostLogin(panel, { request, role, signedIn, initialMode = 'login' }) {
  const section = node('section', '', panel);
  node('h2', 'Courtside account', section);
  const form = node('form', '', section);
  const emailLabel = node('label', 'Email address', form), email = node('input', '', emailLabel);
  email.type = 'email'; email.required = true; email.autocomplete = 'username'; email.maxLength = 254;
  const passwordLabel = node('label', 'Password', form), password = node('input', '', passwordLabel);
  password.type = 'password'; password.required = true; password.autocomplete = 'current-password'; password.maxLength = 128;
  const confirmLabel = node('label', 'Confirm password', form), confirm = node('input', '', confirmLabel);
  confirm.type = 'password'; confirm.autocomplete = 'new-password'; confirm.maxLength = 128;
  const codeLabel = node('label', 'Verification code', form), code = node('input', '', codeLabel);
  code.inputMode = 'numeric'; code.autocomplete = 'one-time-code'; code.pattern = '[0-9]{6}'; code.maxLength = 6;
  const help = node('p', '', form, 'muted');
  const message = node('p', '', form); message.setAttribute('role', 'status');
  const error = node('p', '', form); error.setAttribute('role', 'alert');
  const submit = node('button', 'Sign in', form, 'primary'); submit.type = 'submit';
  const actions = node('div', '', section, 'database-choice-actions');
  const setup = node('button', 'Sign up', actions), reset = node('button', 'Forgot password?', actions), back = node('button', 'Back to sign in', actions), resend = node('button', 'Request another code', actions);
  for (const button of [setup, reset, back, resend]) button.type = 'button';
  const hostHelp = node('details', '', section);
  node('summary', 'How do I become a host?', hostHelp);
  node('p', 'Create an account, verify your email, and ask the tournament administrator to approve that email for host access. Verified accounts can view player stats and results; approved hosts can also manage games and tournaments.', hostHelp);
  let mode = initialMode === 'setup' ? 'setup' : 'login', challengeId = null, busy = false, pendingPassword = '';
  function render() {
    const completing = !!challengeId, choosingPassword = mode === 'setup' || (mode === 'reset' && completing);
    passwordLabel.hidden = mode !== 'login' && !choosingPassword; password.required = !passwordLabel.hidden;
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    password.minLength = choosingPassword ? 8 : 0;
    confirmLabel.hidden = !choosingPassword; confirm.required = choosingPassword;
    codeLabel.hidden = !completing; code.required = completing;
    password.readOnly = confirm.readOnly = code.readOnly = busy;
    email.readOnly = mode === 'verify' || completing || busy;
    setup.hidden = reset.hidden = mode !== 'login'; back.hidden = mode === 'login'; resend.hidden = !completing;
    back.textContent = mode === 'verify' ? 'Verify later' : 'Back to sign in';
    submit.textContent = mode === 'login' ? 'Sign in' : mode === 'setup' ? 'Create account' : mode === 'verify' ? completing ? 'Verify email' : 'Send verification code' : completing ? 'Verify email and save password' : 'Send password reset code';
    help.textContent = mode === 'login' ? 'Use your Courtside account password. If your email is unverified, we’ll help you finish verification.' : mode === 'setup' ? 'Choose a password of 8–128 characters. Create your account now and verify your email when you’re ready. Approved hosts can manage games and tournaments after verification.' : mode === 'verify' ? 'Your account is saved. Email verification is required before signing in. Codes last 30 minutes.' : completing ? 'Choose a password of 8–128 characters. The code expires after 30 minutes.' : 'We’ll email a reset code to the address for your Courtside account.';
    for (const control of [submit, setup, reset, back, resend]) control.disabled = busy;
  }
  function changeMode(next) {
    mode = next; challengeId = null; pendingPassword = ''; password.value = confirm.value = code.value = ''; message.textContent = error.textContent = ''; render(); email.focus();
  }
  function offerVerification(result) {
    pendingPassword = password.value; password.value = confirm.value = code.value = '';
    mode = 'verify'; challengeId = null; message.textContent = result.message; render(); submit.focus();
  }
  setup.onclick = () => changeMode('setup'); reset.onclick = () => changeMode('reset');
  back.onclick = () => {
    const deferred = mode === 'verify'; changeMode('login');
    if (deferred) message.textContent = 'Your account is saved. Sign in when you’re ready to verify your email.';
  };
  resend.onclick = () => { challengeId = null; code.value = ''; render(); form.requestSubmit(); };
  form.onsubmit = async event => {
    event.preventDefault(); if (busy) return; busy = true; error.textContent = ''; render();
    try {
      if (mode === 'setup' || (mode === 'reset' && challengeId)) {
        if ([...password.value].length < 8 || [...password.value].length > 128) throw new Error('Use a password of 8–128 characters.');
        if (password.value !== confirm.value) throw new Error('Passwords do not match.');
      }
      if (mode === 'login') {
        const result = await request('/api/accounts/login', { method: 'POST', body: { email: email.value, password: password.value, role } });
        if (result.verificationRequired) offerVerification(result);
        else { password.value = ''; signedIn(result); }
      } else if (mode === 'setup') {
        const result = await request('/api/accounts/register', { method: 'POST', body: { email: email.value, password: password.value } });
        offerVerification(result);
      } else if (!challengeId) {
        const result = await request('/api/accounts/request', { method: 'POST', body: { email: email.value, purpose: mode, ...(mode === 'verify' ? { password: pendingPassword } : {}) } });
        challengeId = result.challengeId; message.textContent = result.message; render(); code.focus();
      } else {
        const result = await request('/api/accounts/complete', { method: 'POST', body: { challengeId, code: code.value, ...(mode === 'reset' ? { password: password.value } : {}) } });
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
