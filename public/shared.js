(function() {
  // Подключаем шрифт логотипа
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Unbounded:wght@600&display=swap';
  document.head.appendChild(link);

  const saved = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  const token = localStorage.getItem('token');
  if (!token) { window.location.href = '/auth.html'; }
})();

const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
const hasAdminRole = ['admin', 'superadmin'].includes(currentUser.role);
const hasSuperAdminRole = currentUser.role === 'superadmin';

function isAdminModeOn() {
  return hasAdminRole && localStorage.getItem('adminModeOn') === '1';
}

function setAdminMode(on) {
  localStorage.setItem('adminModeOn', on ? '1' : '0');
}

const isAdmin = isAdminModeOn();
const isSuperAdmin = hasSuperAdminRole && isAdminModeOn();

function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  const icon = document.getElementById('themeIcon');
  if (icon) icon.textContent = isDark ? '🌙' : '☀️';
  localStorage.setItem('theme', next);
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  localStorage.removeItem('adminModeOn');
  window.location.href = '/auth.html';
}

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${localStorage.getItem('token')}`
  };
}

function buildNav(activePage) {
  const saved = localStorage.getItem('theme') || 'light';
  const themeIcon = saved === 'dark' ? '☀️' : '🌙';
  const role = currentUser.role || 'student';
  const effectiveRole = isAdminModeOn() ? role : 'student';

  const allLinks = [
    { href: '/tests.html', label: 'Тесты', key: 'tests', icon: '📝', roles: ['student', 'admin', 'superadmin'] },
    { href: '/profile.html', label: 'Профиль', key: 'profile', icon: '👤', roles: ['student', 'admin', 'superadmin'] },
    { href: '/admin.html', label: 'База', key: 'admin', icon: '📚', roles: ['admin', 'superadmin'] },
    { href: '/users.html', label: 'Люди', key: 'users', icon: '👥', roles: ['superadmin'] },
  ];

  const pageTitles = {
    home: 'Главная', tests: 'Тесты',
    profile: 'Профиль', admin: 'База', users: 'Пользователи'
  };
  const mobilePageTitle = pageTitles[activePage] || '';

  const visibleLinks = allLinks.filter(l => l.roles.includes(effectiveRole));

  // Верхнее меню (десктоп) — без "Профиль", он отдельно справа как имя пользователя
  const topLinksHtml = visibleLinks
    .filter(l => l.key !== 'profile')
    .map(l => `<a href="${l.href}" class="nav-link ${activePage === l.key ? 'active' : ''}">${l.label}</a>`)
    .join('');

  const adminToggleHtml = hasAdminRole ? `
    <button class="admin-mode-toggle ${isAdminModeOn() ? 'active' : ''}" onclick="toggleAdminMode()" title="${isAdminModeOn() ? 'Выключить админский режим' : 'Включить админский режим'}">
      ${isAdminModeOn() ? '🛠️ Админ вкл' : '🛠️ Админ выкл'}
    </button>` : '';

  const topHeader = `
    <header class="header">
      <a href="/" class="logo logo-link">
        <svg width="36" height="36" viewBox="0 0 120 120" fill="none" style="flex:none;">
          <rect x="4" y="4" width="112" height="112" rx="28" fill="var(--primary)"/>
          <path d="M4 96 L28 73 L44 87 L64 61 L86 85 L116 65 V120 H4 Z" fill="white" fill-opacity="0.16"/>
          <path d="M4 108 L22 93 L40 103 L58 83 L78 103 L96 91 L116 105 V120 H4 Z" fill="white" fill-opacity="0.30"/>
          <path d="M16 72 H37 L46 86 L58 36 L68 80 L75 64 H90" stroke="white" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M80 52 L98 34 M84 34 H98 V48" stroke="white" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="60" cy="16" r="3.3" fill="var(--gold)"/>
          <circle cx="53.5" cy="17" r="2.4" fill="var(--gold)"/>
          <circle cx="66.5" cy="17" r="2.4" fill="var(--gold)"/>
        </svg>
        <span class="logo-text" style="font-family:var(--font-logo);">Med<span class="logo-accent">Up</span></span>
      </a>
      <nav class="nav-links">${topLinksHtml}</nav>
      <div style="display:flex; align-items:center; gap:10px;">
        ${adminToggleHtml}
        <span class="mobile-page-title">${mobilePageTitle}</span>
        <a href="/profile.html" class="user-name-link ${activePage === 'profile' ? 'active' : ''}">${currentUser.name || ''}</a>
      </div>
    </header>`;

  // Нижняя панель (мобильные) — включает "Профиль" явно, это основной мобильный паттерн
  const bottomLinksHtml = visibleLinks
    .map(l => `<a href="${l.href}" class="bottom-tab ${activePage === l.key ? 'active' : ''}">
        <span class="bottom-tab-icon">${l.icon}</span>
        <span class="bottom-tab-label">${l.label}</span>
      </a>`)
    .join('');

  const bottomBar = `<nav class="bottom-tab-bar">${bottomLinksHtml}</nav>`;

  return topHeader + bottomBar;
}

function initNav(activePage) {
  document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('navContainer');
    if (container) container.innerHTML = buildNav(activePage);
  });
}

function toggleAdminMode() {
  const wasOn = isAdminModeOn();
  setAdminMode(!wasOn);
  location.reload();
}

// Нижняя панель уезжает вниз, когда открыта клавиатура — работает на ЛЮБОЙ
// странице автоматически, без ручной разметки каждого поля ввода отдельно.
document.addEventListener('focusin', (e) => {
  const tag = e.target.tagName;
  const type = (e.target.type || '').toLowerCase();
  const isTextEntry = (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(type)) || tag === 'TEXTAREA';
  if (isTextEntry) document.body.classList.add('keyboard-open');
});

document.addEventListener('focusout', (e) => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') document.body.classList.remove('keyboard-open');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      registration.update();
    } catch (err) {
      console.error('Не удалось зарегистрировать service worker', err);
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    console.log('Установлена новая версия платформы — подхватится при следующем переходе между страницами');
  });
}

if (typeof getPendingCount === 'function') {
  window.addEventListener('load', async () => {
    const count = await getPendingCount();
    if (count > 0 && navigator.onLine) {
      await trySyncPendingResults(authHeaders);
    }
  });

  window.addEventListener('online', async () => {
    await trySyncPendingResults(authHeaders);
  });
}

// Скрытый вход в личную панель — активен только для id=1, для всех остальных
// пользователей полностью беззвучен: ни намёка в интерфейсе, ни какой-либо
// реакции при наборе этой фразы. Поле ввода намеренно исключено, чтобы не
// срабатывало случайно, если это слово когда-нибудь наберётся в чате или форме.
(function() {
  if (currentUser.id !== 1) return;
  const SECRET_PHRASE = 'sidqx2';
  let buffer = '';

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    buffer += e.key.toLowerCase();
    buffer = buffer.slice(-SECRET_PHRASE.length);
    if (buffer === SECRET_PHRASE) {
      window.location.href = '/hq.html';
    }
  });
})();