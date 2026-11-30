// ============================================================
// Раздел "Разбор" (exam.html?mode=analysis) — поиск, фильтры,
// сводка, карточки с раскрытием ответов.
// ============================================================

let allTopics = [];
let analysisCards = [];
let filterTier = 'all';
let searchQuery = '';
let expandedCardId = null;
let expandedDeckId = null;
const dealtDeckIds = new Set();

function isStrong(tier) { return tier === 'blue' || tier === 'green'; }
function isWeak(tier) { return tier === 'yellow' || tier === 'red' || tier === 'black'; }
function isGray(tier) { return tier === 'gray'; }

function matchesTierFilter(card) {
  if (filterTier === 'all') return true;
  if (filterTier === 'strong') return isStrong(card.pp_tier);
  if (filterTier === 'weak') return isWeak(card.pp_tier);
  if (filterTier === 'gray') return isGray(card.pp_tier);
  return true;
}

function matchesSearch(card) {
  if (!searchQuery) return true;
  return card.question.toLowerCase().includes(searchQuery.toLowerCase());
}

function computeSummary(cards) {
  const total = cards.length;
  let strong = 0, weak = 0, gray = 0;
  for (const c of cards) {
    if (isStrong(c.pp_tier)) strong++;
    else if (isWeak(c.pp_tier)) weak++;
    else gray++;
  }
  return {
    total, strong, strongPct: total ? Math.round(strong / total * 100) : 0,
    weak, weakPct: total ? Math.round(weak / total * 100) : 0,
    gray, grayPct: total ? Math.round(gray / total * 100) : 0
  };
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

async function runAnalysis() {
  if (isOfflineRun || !navigator.onLine) {
    document.body.innerHTML = '<p style="padding:60px 20px; text-align:center;">Разбор по вопросам требует подключения к интернету.</p>';
    return;
  }

  try {
    const [cardsRes, topicsRes] = await Promise.all([
      fetch(`/results/question-cards/${selectedSubjectId}`, { headers: authHeaders() }),
      fetch(`/tests/subjects/${selectedSubjectId}/topics`, { headers: authHeaders() })
    ]);
    if (!cardsRes.ok || !topicsRes.ok) throw new Error('Сервер ответил ошибкой');
    analysisCards = await cardsRes.json();
    allTopics = await topicsRes.json();
  } catch (err) {
    document.body.innerHTML = '<p style="padding:60px 20px; text-align:center;">Не удалось загрузить разбор — проверь соединение.</p>';
    return;
  }

  document.getElementById('analysisSection').style.display = 'block';
  renderAll();
}

function renderAll() {
  const container = document.getElementById('analysisGrid');
  container.innerHTML = renderHeader();

  let filtered = analysisCards.filter(c => matchesTierFilter(c) && matchesSearch(c));

  if (filtered.length === 0) {
    container.innerHTML += '<p class="analysis-empty">Нет вопросов по выбранному фильтру</p>';
    return;
  }

  const grouped = {};
  const untouched = [];
  filtered.forEach(c => {
    if (c.topic_id) {
      if (!grouped[c.topic_id]) grouped[c.topic_id] = [];
      grouped[c.topic_id].push(c);
    } else {
      untouched.push(c);
    }
  });

  const decks = [];
  allTopics.forEach(t => {
    const cards = grouped[t.id] || [];
    if (cards.length) decks.push({ id: `topic-${t.id}`, name: t.name, cards });
  });
  if (untouched.length) decks.push({ id: 'untitled', name: 'Без темы', cards: untouched, untouched: true });

  let html = '';
  const opened = decks.find(deck => deck.id === expandedDeckId);
  if (opened) {
    html += renderDeck(opened.id, opened.name, opened.cards, opened.untouched);
    html += `<div class="analysis-deck-grid">${
      decks.filter(deck => deck.id !== expandedDeckId)
        .map(deck => renderDeck(deck.id, deck.name, deck.cards, deck.untouched)).join('')
    }</div>`;
  } else {
    html += `<div class="analysis-deck-grid">${
      decks.map(deck => renderDeck(deck.id, deck.name, deck.cards, deck.untouched)).join('')
    }</div>`;
  }

  container.innerHTML += html || '<p class="analysis-empty">В этом предмете пока нет вопросов</p>';
  if (expandedCardId !== null) {
    requestAnimationFrame(() => syncCardOverflow(document.querySelector(`[data-qid="${expandedCardId}"]`)));
  }
}

function renderHeader() {
  const summary = computeSummary(analysisCards);
  const filterBtns = [
    { key: 'all', label: 'Все', count: analysisCards.length },
    { key: 'strong', label: '🟢 Освоено', count: summary.strong },
    { key: 'weak', label: '🟡 Слабые', count: summary.weak },
    { key: 'gray', label: '⚪ Нет данных', count: summary.gray }
  ];

  return `
    <div class="analysis-header">
      <div class="analysis-top-row">
        <input type="text" class="analysis-search" id="analysisSearch" placeholder="🔍 Найти вопрос..." value="${escHtml(searchQuery)}" oninput="onSearchChange()">
        <div class="analysis-filter-row">
          ${filterBtns.map(f =>
            `<button class="af-btn ${filterTier === f.key ? 'active' : ''}" onclick="setFilter('${f.key}')">
              ${f.label} <span class="af-count">${f.count}</span>
            </button>`
          ).join('')}
        </div>
      </div>
      <div class="analysis-summary">
        <span>📊 <strong>${summary.total}</strong></span>
        <span class="s-strong">✅ <strong>${summary.strong}</strong> (${summary.strongPct}%)</span>
        <span class="s-weak">⚠️ <strong>${summary.weak}</strong> (${summary.weakPct}%)</span>
        <span class="s-gray">⚪ <strong>${summary.gray}</strong> (${summary.grayPct}%)</span>
      </div>
    </div>`;
}

function onSearchChange() {
  const el = document.getElementById('analysisSearch');
  if (el) searchQuery = el.value;
  renderAll();
}

function setFilter(key) {
  filterTier = key;
  renderAll();
}

function toggleCardExpand(qid) {
  const previousId = expandedCardId;
  expandedCardId = expandedCardId === qid ? null : qid;

  const previousCard = previousId !== null
    ? document.querySelector(`[data-qid="${previousId}"]`)
    : null;
  const nextCard = expandedCardId !== null
    ? document.querySelector(`[data-qid="${expandedCardId}"]`)
    : null;

  if (previousCard) {
    previousCard.classList.remove('is-flipped');
    previousCard.classList.remove('qcard-overflow');
    previousCard.style.removeProperty('--expanded-height');
  }
  if (nextCard) {
    nextCard.classList.add('is-flipped');
    requestAnimationFrame(() => syncCardOverflow(nextCard));
  }

  // Если карта исчезла из-за фильтра или поиска — синхронизируем DOM обычным рендером.
  if (expandedCardId !== null && !nextCard) renderAll();
}

function syncCardOverflow(card) {
  if (!card || !card.classList.contains('is-flipped')) return;
  const answers = card.querySelector('.qcard-back .qcard-answers');
  if (!answers) return;

  const requiredHeight = answers.scrollHeight + 28;
  const needsExpansion = requiredHeight > card.clientHeight + 2;
  card.classList.toggle('qcard-overflow', needsExpansion);
  if (needsExpansion) card.style.setProperty('--expanded-height', `${requiredHeight}px`);
  else card.style.removeProperty('--expanded-height');
}

function toggleDeck(deckId) {
  expandedDeckId = expandedDeckId === deckId ? null : deckId;
  expandedCardId = null;
  renderAll();
}

function renderDeck(deckId, name, cards, untouched = false) {
  const isOpen = expandedDeckId === deckId;
  const shouldAnimate = isOpen && !dealtDeckIds.has(deckId);
  if (isOpen) dealtDeckIds.add(deckId);
  const cardRenderer = isAdmin ? renderAdminCard : renderStudentCard;
  const safeName = escHtml(name);

  if (!isOpen) {
    return `
      <button class="analysis-deck analysis-deck-closed ${untouched ? 'analysis-deck-untitled' : ''}"
              onclick="toggleDeck('${deckId}')">
        <span class="deck-title">${safeName}</span>
        <span class="deck-count">${cards.length} ${questionWord(cards.length)}</span>
      </button>`;
  }

  const hasFlippedCard = cards.some(card => card.question_id === expandedCardId);
  return `
    <section class="analysis-deck analysis-deck-open ${untouched ? 'analysis-deck-untitled' : ''} ${hasFlippedCard ? 'deck-card-active' : ''} ${shouldAnimate ? 'deck-first-open' : 'deck-was-dealt'}">
      <div class="qcard-grid deck-card-grid">
        <div class="deck-joker" onclick="toggleDeck('${deckId}')" role="button" tabindex="0" aria-label="Свернуть колоду">
          <iframe class="joker-frame" src="/joker.html?embedded=1" title="Карта джокера" tabindex="-1"></iframe>
        </div>
        ${cards.map((card, index) => cardRenderer(card, index)).join('')}
      </div>
    </section>`;
}

function questionWord(count) {
  const n = Math.abs(count) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return 'вопросов';
  if (last === 1) return 'вопрос';
  if (last >= 2 && last <= 4) return 'вопроса';
  return 'вопросов';
}

function renderStudentCard(c, dealIndex = 0) {
  const tc = 'pp-' + (c.pp_tier || 'gray');
  const ppLabel = c.pp === null ? '⚪ Реши ещё' : `${c.pp_tier === 'gray' ? '⚪' : c.pp_tier === 'black' ? '⬛' : c.pp_tier === 'red' ? '🔴' : c.pp_tier === 'yellow' ? '🟡' : c.pp_tier === 'green' ? '🟢' : '🔵'} ${Math.round(c.pp)}%`;
  const isExpanded = expandedCardId === c.question_id;

  return `
    <div class="qcard ${tc} ${isExpanded ? 'is-flipped' : ''}" data-qid="${c.question_id}" style="--deal-index:${dealIndex}" onclick="toggleCardExpand(${c.question_id})">
      ${renderQuestionFaces(c, ppLabel)}
    </div>`;
}

function renderAdminCard(c, dealIndex = 0) {
  const isExpanded = expandedCardId === c.question_id;

  return `
    <div class="qcard ${isExpanded ? 'is-flipped' : ''}" data-qid="${c.question_id}" onclick="toggleCardExpand(${c.question_id})" style="--deal-index:${dealIndex};${c.topic_name ? `border-left: 4px solid ${topicColor(c.topic_id)}` : ''}">
      ${renderQuestionFaces(c)}
    </div>`;
}

function renderQuestionFaces(c, ppLabel = '') {
  const answers = c.answers || [];
  return `
    <div class="qcard-flipper">
      <div class="qcard-face qcard-front">
        <div class="qcard-top">
          <span class="qcard-num">№${c.number}</span>
          ${ppLabel ? `<span class="qcard-pp">${ppLabel}</span>` : ''}
        </div>
        <div class="qcard-text">${escHtml(c.question)}</div>
        <div class="qcard-stats">
          <span class="qcard-stat ok">✅ ${c.correct}</span>
          <span class="qcard-stat fail">❌ ${c.wrong}</span>
        </div>
      </div>
      <div class="qcard-face qcard-back">
        <div class="qcard-answers">
          ${answers.map((a, i) => `
            <div class="qcard-answer ${a.correct ? 'ans-correct' : ''}">
              ${a.correct ? '✅ ' : ''}${escHtml(a.text)}
            </div>
          `).join('')}
        </div>
      </div>
    </div>`;
}

function topicColor(topicId) {
  const COLORS = ['#3B7DD8', '#22C9A5', '#E8A33D', '#C0392B', '#8E5FD9', '#2ECC9A', '#D4739A', '#5A9C4F'];
  const idx = allTopics.findIndex(t => t.id === topicId);
  return idx === -1 ? '#8899AA' : COLORS[idx % COLORS.length];
}
