let cheatTimer = null;
let cheatStartedAt = 0;
let currentCheatSheets = [];

async function runCheatSheets() {
  if (!isAdmin) {
    document.body.innerHTML = '<p style="padding:60px 20px;text-align:center;">Шпаргалки доступны только администраторам.</p>';
    return;
  }

  try {
    const savedRes = await fetch(`/tests/subjects/${selectedSubjectId}/ai-cheatsheets`, { headers: authHeaders() });
    const saved = await savedRes.json();
    if (savedRes.ok && saved.exists) {
      renderCheatSheets(saved.sheets || [], {
        saved: true,
        stale: saved.stale,
        generatedAt: saved.generated_at,
        generatedBy: saved.generated_by_name
      });
      return;
    }
  } catch (_) {}

  renderCheatStartScreen();
}

function renderCheatStartScreen() {
  document.body.innerHTML = `
    <div class="cheat-start-screen">
      <div class="cheat-start-card">
        <div class="cheat-start-icon">📚</div>
        <h1>Шпаргалки по темам</h1>
        <p>ИИ свяжет вопросы внутри тем, выделит последовательности, ключевые факты и экзаменационные ловушки.</p>
        <button class="btn btn-primary" id="startCheatBtn">Начать создание</button>
        <button class="btn btn-secondary" onclick="location.href='/tests.html'">Отмена</button>
      </div>
    </div>`;
  document.getElementById('startCheatBtn').onclick = generateCheatSheets;
}

async function generateCheatSheets() {
  document.body.innerHTML = `
    <div class="cheat-progress-screen">
      <div class="cheat-progress-card">
        <div class="cheat-ai-orb">🧠</div>
        <h1>ИИ создаёт шпаргалки</h1>
        <div class="cheat-stage-list">
          <div class="active">● Собираю вопросы по темам</div>
          <div>○ Связываю понятия и последовательности</div>
          <div>○ Выделяю ключевые факты</div>
          <div>○ Проверяю результат</div>
        </div>
        <div id="cheatStatus">Подготавливаю материал...</div>
        <div id="cheatTimer">⏱ 0:00</div>
      </div>
    </div>`;
  startCheatTimer();
  const stages = [
    'Собираю вопросы по темам...',
    'Связываю понятия и последовательности...',
    'Выделяю ключевые факты и ловушки...',
    'Проверяю результат...'
  ];
  let stage = 0;
  const stageTimer = setInterval(() => {
    stage = Math.min(stage + 1, 3);
    document.querySelectorAll('.cheat-stage-list div').forEach((el, i) => {
      el.classList.toggle('active', i === stage);
      el.classList.toggle('done', i < stage);
      el.textContent = `${i < stage ? '✓' : i === stage ? '●' : '○'} ${stages[i].replace('...', '')}`;
    });
    document.getElementById('cheatStatus').textContent = stages[stage];
  }, 2300);

  try {
    const res = await fetch(`/tests/subjects/${selectedSubjectId}/ai-cheatsheets`, {
      method: 'POST', headers: authHeaders()
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Ошибка создания шпаргалок');
    clearInterval(stageTimer);
    stopCheatTimer();
    currentCheatSheets = data.sheets || [];
    renderCheatSheets(currentCheatSheets, { saved: false });
  } catch (err) {
    clearInterval(stageTimer);
    stopCheatTimer();
    document.getElementById('cheatStatus').textContent = `❌ ${err.message}`;
  }
}

function startCheatTimer() {
  cheatStartedAt = Date.now();
  cheatTimer = setInterval(() => {
    const seconds = Math.floor((Date.now() - cheatStartedAt) / 1000);
    const el = document.getElementById('cheatTimer');
    if (el) el.textContent = `⏱ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }, 250);
}

function stopCheatTimer() {
  clearInterval(cheatTimer);
  cheatTimer = null;
}

function renderCheatSheets(sheets, meta = {}) {
  currentCheatSheets = sheets;
  const savedInfo = meta.saved
    ? `Сохранено ${new Date(meta.generatedAt).toLocaleString('ru-RU')} · ${escapeCheatHtml(meta.generatedBy || 'Администратор')}`
    : 'Предпросмотр — материал ещё не сохранён';
  const staleWarning = meta.stale
    ? '<div class="cheat-stale-warning">⚠️ Вопросы или темы изменились. Сохранённая версия устарела.</div>'
    : '';
  document.body.innerHTML = `
    <button class="fullscreen-exit" onclick="location.href='/tests.html'">✕ Закрыть</button>
    <main class="cheat-sheets-page">
      <div class="cheat-sheets-header">
        <h1>📚 Шпаргалки по темам</h1>
        <p>${savedInfo}</p>
        ${staleWarning}
        <div class="cheat-page-actions">
          ${meta.saved ? '' : '<button class="btn btn-primary" id="saveCheatBtn">💾 Сохранить</button>'}
          <button class="btn btn-secondary" id="regenerateCheatBtn">🔄 Перегенерировать</button>
        </div>
      </div>
      ${sheets.map(renderCheatSheet).join('')}
    </main>`;
  document.getElementById('regenerateCheatBtn').onclick = generateCheatSheets;
  const save = document.getElementById('saveCheatBtn');
  if (save) save.onclick = saveCheatSheets;
}

async function saveCheatSheets() {
  const button = document.getElementById('saveCheatBtn');
  if (!button) return;
  button.disabled = true;
  button.textContent = '⏳ Сохраняю...';
  try {
    const res = await fetch(`/tests/subjects/${selectedSubjectId}/ai-cheatsheets-save`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ sheets: currentCheatSheets })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Не удалось сохранить');
    renderCheatSheets(currentCheatSheets, {
      saved: true,
      stale: false,
      generatedAt: data.saved_at,
      generatedBy: currentUser.name || 'Администратор'
    });
  } catch (err) {
    button.disabled = false;
    button.textContent = '💾 Сохранить';
    alert(err.message);
  }
}

function renderCheatSheet(sheet) {
  const list = (items) => (Array.isArray(items) && items.length)
    ? `<ul>${items.map(item => `<li>${escapeCheatHtml(item)}</li>`).join('')}</ul>`
    : '<p class="cheat-empty">Нет отдельного блока</p>';
  return `
    <article class="cheat-sheet-card">
      <h2>${escapeCheatHtml(sheet.title || 'Тема')}</h2>
      <p class="cheat-summary">${escapeCheatHtml(sheet.summary || '')}</p>
      <div class="cheat-columns">
        <section><h3>Ключевые факты</h3>${list(sheet.key_points)}</section>
        <section><h3>Связи</h3>${list(sheet.connections)}</section>
        <section><h3>Последовательность</h3>${list(sheet.sequence)}</section>
        <section><h3>Экзаменационные ловушки</h3>${list(sheet.traps)}</section>
      </div>
    </article>`;
}

function escapeCheatHtml(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
