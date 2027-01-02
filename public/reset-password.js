// Strona ustawiania nowego hasła. Link z e-maila (`sendAuthEmail`) ma parametry `oobCode` i `lang`.
import { checkPassword, MIN_LENGTH } from '/assets/password-rules.js';

const TEXTS = {
  pl: {
    title: 'Ustaw nowe hasło',
    loading: 'Sprawdzamy link…',
    account: 'Konto: ',
    password: 'Nowe hasło',
    show: 'Pokaż hasło',
    hide: 'Ukryj hasło',
    length: `Minimum ${MIN_LENGTH} znaków`,
    lowercase: 'Co najmniej jedna mała litera',
    uppercase: 'Co najmniej jedna duża litera',
    special: 'Co najmniej jeden znak specjalny, np. ! ? @ #',
    met: 'Spełnione',
    notMet: 'Niespełnione',
    submit: 'Zapisz hasło',
    saving: 'Zapisujemy…',
    doneTitle: 'Hasło zmienione',
    done: 'Wróć do aplikacji i zaloguj się.',
    invalidTitle: 'Link nie działa',
    invalid: 'Link wygasł albo został już użyty. Poproś o nowy na ekranie logowania.',
    rejected: 'To hasło nie zostało przyjęte. Użyj liter bez polskich znaków i znaku specjalnego, np. ! ? @ #.',
    failed: 'Nie udało się połączyć. Sprawdź internet i spróbuj ponownie.',
    retry: 'Spróbuj ponownie',
  },
  en: {
    title: 'Set a new password',
    loading: 'Checking the link…',
    account: 'Account: ',
    password: 'New password',
    show: 'Show password',
    hide: 'Hide password',
    length: `At least ${MIN_LENGTH} characters`,
    lowercase: 'At least one lowercase letter',
    uppercase: 'At least one uppercase letter',
    special: 'At least one special character, e.g. ! ? @ #',
    met: 'Met',
    notMet: 'Not met',
    submit: 'Save password',
    saving: 'Saving…',
    doneTitle: 'Password changed',
    done: 'Go back to the app and sign in.',
    invalidTitle: 'This link does not work',
    invalid: 'The link has expired or has already been used. Request a new one on the sign-in screen.',
    rejected: 'This password was not accepted. Use letters without accents and a special character, e.g. ! ? @ #.',
    failed: 'Could not connect. Check your internet connection and try again.',
    retry: 'Try again',
  },
};

const LINK_ERRORS = ['INVALID_OOB_CODE', 'EXPIRED_OOB_CODE', 'MISSING_OOB_CODE', 'USER_DISABLED', 'USER_NOT_FOUND', 'EMAIL_NOT_FOUND'];
const PASSWORD_ERRORS = ['PASSWORD_DOES_NOT_MEET_REQUIREMENTS', 'WEAK_PASSWORD'];
const RULES = ['length', 'lowercase', 'uppercase', 'special'];

const params = new URLSearchParams(location.search);
const oobCode = params.get('oobCode');
const language = params.get('lang') === 'en' ? 'en' : 'pl';
const text = TEXTS[language];
const element = (id) => document.getElementById(id);

/** Bez `newPassword` tylko sprawdza link i zwraca adres konta. */
async function resetPassword(newPassword) {
  const { apiKey } = await (await fetch('/__/firebase/init.json')).json();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oobCode, newPassword }),
  });
  const body = await response.json();
  // Komunikat bywa z opisem, np. „WEAK_PASSWORD : Password should be…”.
  if (!response.ok) throw new Error(String(body.error?.message).split(' ')[0]);
  return body;
}

function showMessage(title, message) {
  element('form').hidden = true;
  element('title').textContent = title;
  element('message').textContent = message;
  element('message').hidden = false;
  document.title = `${title} - kidZone`;
}

function updateRules() {
  const result = checkPassword(element('password').value);
  for (const rule of RULES) {
    const item = element(`rule-${rule}`);
    item.classList.toggle('met', result[rule]);
    item.querySelector('.sr-only').textContent = ` (${result[rule] ? text.met : text.notMet})`;
  }
  return RULES.every((rule) => result[rule]);
}

async function checkLink() {
  element('retry').hidden = true;
  showMessage(text.title, text.loading);
  if (!oobCode) return showMessage(text.invalidTitle, text.invalid);
  try {
    const { email, requestType } = await resetPassword();
    if (requestType !== 'PASSWORD_RESET') return showMessage(text.invalidTitle, text.invalid);
    element('account').textContent = text.account + email;
    element('email').value = email;
    element('message').hidden = true;
    element('form').hidden = false;
    element('password').focus();
  } catch (error) {
    if (LINK_ERRORS.includes(error.message)) return showMessage(text.invalidTitle, text.invalid);
    showMessage(text.title, text.failed);
    element('retry').hidden = false;
  }
}

async function save(event) {
  event.preventDefault();
  const submit = element('submit');
  if (submit.disabled || !updateRules()) return;
  submit.disabled = true;
  submit.textContent = text.saving;
  element('error').hidden = true;
  try {
    await resetPassword(element('password').value);
    element('password').value = '';
    showMessage(text.doneTitle, text.done);
    element('title').focus();
  } catch (error) {
    if (LINK_ERRORS.includes(error.message)) return showMessage(text.invalidTitle, text.invalid);
    element('error').textContent = PASSWORD_ERRORS.includes(error.message) ? text.rejected : text.failed;
    element('error').hidden = false;
    submit.disabled = false;
  } finally {
    submit.textContent = text.submit;
  }
}

document.documentElement.lang = language;
element('password-label').textContent = text.password;
element('submit').textContent = text.submit;
element('retry').textContent = text.retry;
element('toggle').setAttribute('aria-label', text.show);
for (const rule of RULES) {
  const item = document.createElement('li');
  item.id = `rule-${rule}`;
  const label = document.createElement('span');
  label.textContent = text[rule];
  const status = document.createElement('span');
  status.className = 'sr-only';
  label.append(status);
  item.append(label);
  element('rules').append(item);
}
updateRules();

element('password').addEventListener('input', () => {
  element('submit').disabled = !updateRules();
  element('error').hidden = true;
});
element('toggle').addEventListener('click', () => {
  const visible = element('password').type === 'password';
  element('password').type = visible ? 'text' : 'password';
  element('toggle').setAttribute('aria-pressed', String(visible));
  element('toggle').setAttribute('aria-label', visible ? text.hide : text.show);
});
element('retry').addEventListener('click', checkLink);
element('form').addEventListener('submit', save);
checkLink();
