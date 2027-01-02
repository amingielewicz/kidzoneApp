// Strona dla linków z e-maili o koncie: potwierdzenie adresu, zmiana adresu, nowe hasło, przywrócenie adresu.
// Link (`sendAuthEmail`) ma parametry `oobCode`, `mode` i `lang`. Rodzaj operacji podaje Firebase,
// a `mode` służy tylko do wyboru tekstu, gdy link jest nieważny.
import { checkPassword, MIN_LENGTH } from '/assets/password-rules.js';

const TEXTS = {
  pl: {
    loading: 'Sprawdzamy link…',
    account: 'Konto: ',
    password: 'Nowe hasło',
    show: 'Pokaż hasło',
    hide: 'Ukryj hasło',
    length: `Minimum ${MIN_LENGTH} znaków`,
    lowercase: 'Co najmniej jedna mała litera',
    uppercase: 'Co najmniej jedna duża litera',
    special: 'Co najmniej jeden znak specjalny, np.\u00a0!\u00a0?\u00a0@\u00a0#',
    met: 'Spełnione',
    notMet: 'Niespełnione',
    saving: 'Zapisujemy…',
    invalidTitle: 'Link nie działa',
    rejected: 'To hasło nie zostało przyjęte. Użyj liter bez polskich znaków i znaku specjalnego, np.\u00a0!\u00a0?\u00a0@\u00a0#.',
    taken: 'Ten adres jest już używany przez inne konto.',
    failed: 'Nie udało się połączyć. Sprawdź internet i spróbuj ponownie.',
    retry: 'Spróbuj ponownie',
    PASSWORD_RESET: {
      title: 'Ustaw nowe hasło',
      button: 'Zapisz hasło',
      doneTitle: 'Hasło zmienione',
      done: 'Wróć do aplikacji i zaloguj się.',
      invalid: 'Link wygasł albo został już użyty. Poproś o nowy na ekranie logowania.',
    },
    VERIFY_EMAIL: {
      title: 'Potwierdź swój adres e-mail',
      intro: 'Kliknij przycisk, aby potwierdzić, że to Twój adres.',
      button: 'Potwierdź adres',
      doneTitle: 'Adres potwierdzony',
      done: 'Wróć do aplikacji i zaloguj się.',
      invalid: 'Link wygasł albo został już użyty. Spróbuj zalogować się w aplikacji. Jeśli adres nie jest jeszcze potwierdzony, poproś tam o nowy link.',
    },
    VERIFY_AND_CHANGE_EMAIL: {
      title: 'Potwierdź nowy adres e-mail',
      intro: 'Kliknij przycisk, aby używać tego adresu w kidZone.',
      account: 'Nowy adres: ',
      button: 'Potwierdź nowy adres',
      doneTitle: 'Adres zmieniony',
      done: 'Wróć do aplikacji i zaloguj się nowym adresem.',
      invalid: 'Link wygasł albo został już użyty. Spróbuj zalogować się nowym adresem. Jeśli to się nie uda, zaloguj się starym i ponów zmianę w Profilu.',
    },
    RECOVER_EMAIL: {
      title: 'Przywróć poprzedni adres',
      intro: 'Adres Twojego konta kidZone został zmieniony. Jeśli to nie Twoja zmiana, przywróć poprzedni.',
      account: 'Poprzedni adres: ',
      button: 'Przywróć adres',
      doneTitle: 'Adres przywrócony',
      done: 'Ustaw teraz nowe hasło: na ekranie logowania w aplikacji wybierz „Nie pamiętasz hasła?”.',
      invalid: 'Link wygasł albo został już użyty. Jeśli nie możesz zalogować się na swoje konto, napisz do nas.',
    },
  },
  en: {
    loading: 'Checking the link…',
    account: 'Account: ',
    password: 'New password',
    show: 'Show password',
    hide: 'Hide password',
    length: `At least ${MIN_LENGTH} characters`,
    lowercase: 'At least one lowercase letter',
    uppercase: 'At least one uppercase letter',
    special: 'At least one special character, e.g.\u00a0!\u00a0?\u00a0@\u00a0#',
    met: 'Met',
    notMet: 'Not met',
    saving: 'Saving…',
    invalidTitle: 'This link does not work',
    rejected: 'This password was not accepted. Use letters without accents and a special character, e.g.\u00a0!\u00a0?\u00a0@\u00a0#.',
    taken: 'This address is already used by another account.',
    failed: 'Could not connect. Check your internet connection and try again.',
    retry: 'Try again',
    PASSWORD_RESET: {
      title: 'Set a new password',
      button: 'Save password',
      doneTitle: 'Password changed',
      done: 'Go back to the app and sign in.',
      invalid: 'The link has expired or has already been used. Request a new one on the sign-in screen.',
    },
    VERIFY_EMAIL: {
      title: 'Confirm your email address',
      intro: 'Tap the button to confirm that this address is yours.',
      button: 'Confirm address',
      doneTitle: 'Address confirmed',
      done: 'Go back to the app and sign in.',
      invalid: 'The link has expired or has already been used. Try signing in to the app. If the address is not confirmed yet, request a new link there.',
    },
    VERIFY_AND_CHANGE_EMAIL: {
      title: 'Confirm your new email address',
      intro: 'Tap the button to use this address in kidZone.',
      account: 'New address: ',
      button: 'Confirm new address',
      doneTitle: 'Address changed',
      done: 'Go back to the app and sign in with the new address.',
      invalid: 'The link has expired or has already been used. Try signing in with the new address. If that fails, sign in with the old one and repeat the change in your Profile.',
    },
    RECOVER_EMAIL: {
      title: 'Restore your previous address',
      intro: 'The address of your kidZone account was changed. If this was not you, restore the previous one.',
      account: 'Previous address: ',
      button: 'Restore address',
      doneTitle: 'Address restored',
      done: 'Now set a new password: choose “Forgot password?” on the sign-in screen of the app.',
      invalid: 'The link has expired or has already been used. If you cannot sign in to your account, contact us.',
    },
  },
};

const MODES = { verifyEmail: 'VERIFY_EMAIL', verifyAndChangeEmail: 'VERIFY_AND_CHANGE_EMAIL', recoverEmail: 'RECOVER_EMAIL' };
const LINK_ERRORS = ['INVALID_OOB_CODE', 'EXPIRED_OOB_CODE', 'MISSING_OOB_CODE', 'USER_DISABLED', 'USER_NOT_FOUND', 'EMAIL_NOT_FOUND'];
const FORM_ERRORS = { PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'rejected', WEAK_PASSWORD: 'rejected', EMAIL_EXISTS: 'taken' };
const RULES = ['length', 'lowercase', 'uppercase', 'special'];

const params = new URLSearchParams(location.search);
const oobCode = params.get('oobCode');
const language = params.get('lang') === 'en' ? 'en' : 'pl';
const text = TEXTS[language];
const element = (id) => document.getElementById(id);

/** Rodzaj operacji; przed odpowiedzią Firebase zgadujemy go z linku. */
let action = MODES[params.get('mode')] ?? 'PASSWORD_RESET';
const isReset = () => action === 'PASSWORD_RESET';

async function callFirebase(method, body) {
  const { apiKey } = await (await fetch('/__/firebase/init.json')).json();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oobCode, ...body }),
  });
  const result = await response.json();
  // Komunikat bywa z opisem, np. „WEAK_PASSWORD : Password should be…”.
  if (!response.ok) throw new Error(String(result.error?.message).split(' ')[0]);
  return result;
}

function showMessage(title, message) {
  element('form').hidden = true;
  element('title').textContent = title;
  element('message').textContent = message;
  element('message').hidden = false;
  document.title = `${title} - kidZone`;
}

const showInvalid = () => showMessage(text.invalidTitle, text[action].invalid);

function updateRules() {
  const result = checkPassword(element('password').value);
  for (const rule of RULES) {
    const item = element(`rule-${rule}`);
    item.classList.toggle('met', result[rule]);
    item.querySelector('.sr-only').textContent = ` (${result[rule] ? text.met : text.notMet})`;
  }
  return RULES.every((rule) => result[rule]);
}

function showForm(address) {
  showMessage(text[action].title, text[action].intro ?? '');
  element('message').hidden = isReset();
  element('account').textContent = (text[action].account ?? text.account) + address;
  element('submit').textContent = text[action].button;
  element('reset').hidden = !isReset();
  element('submit').disabled = isReset();
  element('form').hidden = false;
  if (isReset()) {
    element('email').value = address;
    element('password').focus();
  }
}

/** Sprawdzenie linku nie zużywa go. Operację wykonuje dopiero przycisk, bo skanery poczty same otwierają linki. */
async function checkLink() {
  element('retry').hidden = true;
  showMessage(text[action].title, text.loading);
  if (!oobCode) return showInvalid();
  try {
    const { email, newEmail, requestType } = await callFirebase('resetPassword');
    if (!text[requestType]?.title) return showInvalid();
    action = requestType;
    showForm(action === 'VERIFY_AND_CHANGE_EMAIL' ? newEmail : email);
  } catch (error) {
    if (LINK_ERRORS.includes(error.message)) return showInvalid();
    showMessage(text[action].title, text.failed);
    element('retry').hidden = false;
  }
}

async function save(event) {
  event.preventDefault();
  const submit = element('submit');
  if (submit.disabled || (isReset() && !updateRules())) return;
  submit.disabled = true;
  submit.textContent = text.saving;
  element('error').hidden = true;
  try {
    if (isReset()) await callFirebase('resetPassword', { newPassword: element('password').value });
    else await callFirebase('update');
    element('password').value = '';
    showMessage(text[action].doneTitle, text[action].done);
    element('title').focus();
  } catch (error) {
    if (LINK_ERRORS.includes(error.message)) return showInvalid();
    element('error').textContent = text[FORM_ERRORS[error.message] ?? 'failed'];
    element('error').hidden = false;
    submit.disabled = false;
    submit.textContent = text[action].button;
  }
}

document.documentElement.lang = language;
element('password-label').textContent = text.password;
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
