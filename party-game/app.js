// Telegram WebApp
const tg = window.Telegram?.WebApp;
// `tg` alone is NOT a surface test: telegram-web-app.js is loaded on every visit,
// so window.Telegram.WebApp exists in a plain browser too and every event was
// reporting surface:'telegram'. initData is empty outside Telegram — that is the
// real test, and it is the one party_game_open in index.html already used.
const inTelegram = !!(window.Telegram?.WebApp?.initData);
if (tg) {
  tg.ready();
  tg.expand();
}

const BOT_USERNAME = 'charlie_party_bot';

// i18n strings
const i18n = isEn ? {
  title: '🎲 Party Game',
  subtitle: 'Pick a game and play with friends!',
  truth: '🎯 Truth', dare: '🔥 Dare', never: '🍺 Never Have I Ever', rather: '⚖️ Would You Rather',
  random: '🎲 Random question', invite: '📢 Invite friends', next: '➡️ Next', back: '← Back',
  share: '📢 Share this question', iDid: '🍺 I did!', notMe: '😇 Not me!',
  choose: 'Would you rather...?', mix: '🎲 Mix',
  sessionTitle: '🏆 Your session', questions: 'questions', truths: '🎯 truths', dares: '🔥 dares',
  nevers: '🍺 never', choices: '⚖️ choices',
  shareResult: '📢 Share results', continueGame: '🎲 Continue', toMenu: '← Menu',
  played: 'played', rounds: 'rounds in Party Game!',
  confessions: 'confessions',
  playToo: 'Play too →',
  funTitles: ['🎉 Party started!', '🔥 You\'re on fire!', '🎊 Party legend!', '🤩 Unstoppable!']
} : {
  title: '🎲 Party Game',
  subtitle: 'Обери гру та грай з друзями!',
  truth: '🎯 Правда', dare: '🔥 Дія', never: '🍺 Я ніколи не...', rather: '⚖️ Що б ти обрав?',
  random: '🎲 Випадкове питання', invite: '📢 Запросити друзів', next: '➡️ Наступне', back: '← Назад',
  share: '📢 Поділитися питанням', iDid: '🍺 Я робив!', notMe: '😇 Не я!',
  choose: 'Що б ти обрав?', mix: '🎲 Мікс',
  sessionTitle: '🏆 Твоя сесія', questions: 'питань', truths: '🎯 правд', dares: '🔥 дій',
  nevers: '🍺 ніколи', choices: '⚖️ виборів',
  shareResult: '📢 Поділитися результатом', continueGame: '🎲 Продовжити гру', toMenu: '← В меню',
  played: 'зіграв', rounds: 'раундів у Party Game!',
  confessions: 'зізнань',
  playToo: 'Грай і ти →',
  funTitles: ['🎉 Вечірка в розпалі!', '🔥 Ти вогонь!', '🎊 Легенда вечірки!', '🤩 Нестримний/нестримна!']
};

let currentMode = null;
let questionCount = 0;
let currentQuestion = null;
let usedIndices = {};
let sessionStats = { total: 0, truth: 0, dare: 0, never: 0, rather: 0, drinks: 0, clean: 0 };
const SUMMARY_INTERVAL = 10;
const SHARE_NUDGE_INTERVAL = 5;
let lastSummaryAt = 0;   // guards the summary gate (see nextQuestion)
// Depth markers are scoped to the page load, like sessionStats itself (which is
// never reset — starting a second game keeps counting up). So each mark can only
// be reached once anyway; depthSent is the explicit guard for that.
const DEPTH_MARKS = [1, 3, 5];  // below SUMMARY_INTERVAL on purpose (see nextQuestion)
const depthSent = {};
let nudgeDismissed = false;

function pick(arr, mode) {
  if (!usedIndices[mode]) usedIndices[mode] = new Set();
  if (usedIndices[mode].size >= arr.length) usedIndices[mode].clear();
  let idx;
  do { idx = Math.floor(Math.random() * arr.length); } while (usedIndices[mode].has(idx));
  usedIndices[mode].add(idx);
  return arr[idx];
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function showMenu() {
  currentMode = null;
  questionCount = 0;
  showScreen('menu');
  if (tg) tg.BackButton.hide();
}

function startGame(mode) {
  currentMode = mode;
  questionCount = 0;
  lastSummaryAt = 0;
  showScreen('game');
  if (tg) {
    tg.BackButton.show();
    tg.BackButton.onClick(showMenu);
  }
  updateTitle();
  nextQuestion();
}

function updateTitle() {
  const titles = {
    truth: i18n.truth,
    dare: i18n.dare,
    never: i18n.never,
    rather: i18n.rather,
    random: i18n.mix
  };
  document.getElementById('game-title').textContent = titles[currentMode] || i18n.mix;
}

function showShareNudge() {
  const nudge = document.getElementById('share-nudge');
  if (!nudge || nudgeDismissed) return;
  const msgs = isEn
    ? ['Friends make it better!', 'Challenge someone!', 'Share the fun!']
    : ['З друзями веселіше!', 'Кинь виклик другу!', 'Поділись весельком!'];
  document.getElementById('nudge-text').textContent = msgs[Math.floor(Math.random() * msgs.length)];
  nudge.classList.add('visible');
  setTimeout(() => nudge.classList.remove('visible'), 4000);
}

function dismissNudge() {
  const nudge = document.getElementById('share-nudge');
  if (nudge) nudge.classList.remove('visible');
  nudgeDismissed = true;
}

function nextQuestion() {
  // Show summary every N questions.
  // lastSummaryAt is what makes this fire ONCE per interval. Without it the
  // gate stays true at the same questionCount, so "Continue" re-entered this
  // function and bounced straight back to the summary — the game dead-ended
  // at question 10 and no later round, ad or nudge was ever reachable.
  if (questionCount > 0 && questionCount % SUMMARY_INTERVAL === 0 && lastSummaryAt !== questionCount) {
    lastSummaryAt = questionCount;
    showSummary();
    return;
  }

  // Show rewarded ad every 10 questions
  if (questionCount > 0 && questionCount % 10 === 0 && typeof show_10917064 === 'function') {
    show_10917064().catch(() => {});
  }

  // Show share nudge every 5 questions (but not on summary intervals)
  if (questionCount > 0 && questionCount % SHARE_NUDGE_INTERVAL === 0 && questionCount % SUMMARY_INTERVAL !== 0) {
    showShareNudge();
  }

  questionCount++;
  sessionStats.total++;
  document.getElementById('counter').textContent = '#' + questionCount;

  // Early depth markers. Added 2026-09-20: the 8 days party_game_summary has
  // been live produced 7 opens and exactly 1 summary, i.e. ~86% of players
  // leave before round 10 — but summary only fires at 10/20/30, so we are
  // blind over precisely the stretch where they go. n=1 cannot locate a
  // drop-off, and guessing at PACK_CTA_AFTER off it is the bet this event
  // exists to replace. Milestones stay below the summary so the two never
  // double-count; fires once per milestone per session.
  if (DEPTH_MARKS.indexOf(sessionStats.total) !== -1 && !depthSent[sessionStats.total]) {
    depthSent[sessionStats.total] = true;
    try {
      gtag('event', 'party_game_depth', {
        rounds: sessionStats.total,
        surface: inTelegram ? 'telegram' : 'browser',
        lang: isEn ? 'en' : 'uk'
      });
    } catch (e) {}
  }

  let mode = currentMode;
  if (mode === 'random') {
    mode = ['truth', 'dare', 'never', 'rather'][Math.floor(Math.random() * 4)];
  }
  // Track per-category
  if (sessionStats[mode] !== undefined) sessionStats[mode]++;

  const card = document.getElementById('question-card');
  card.classList.remove('pop');
  void card.offsetWidth;
  card.classList.add('pop');

  const ratherOpts = document.getElementById('rather-options');
  const neverBtns = document.getElementById('never-btns');
  ratherOpts.classList.add('hidden');
  neverBtns.classList.add('hidden');

  // Reset option button styles
  document.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));

  if (tg) tg.HapticFeedback?.impactOccurred('light');

  if (mode === 'truth') {
    currentQuestion = pick(TRUTHS, 'truth');
    document.getElementById('question-text').textContent = '🎯 ' + currentQuestion;
  } else if (mode === 'dare') {
    currentQuestion = pick(DARES, 'dare');
    document.getElementById('question-text').textContent = '🔥 ' + currentQuestion;
  } else if (mode === 'never') {
    currentQuestion = pick(NEVERS, 'never');
    document.getElementById('question-text').textContent = currentQuestion;
    neverBtns.classList.remove('hidden');
  } else if (mode === 'rather') {
    const pair = pick(RATHERS, 'rather');
    currentQuestion = pair;
    document.getElementById('question-text').textContent = i18n.choose;
    document.getElementById('optA').textContent = pair[0];
    document.getElementById('optB').textContent = pair[1];
    ratherOpts.classList.remove('hidden');
  }
}

function vote(choice) {
  if (tg) tg.HapticFeedback?.impactOccurred('medium');
  const btns = document.querySelectorAll('.option-btn');
  btns.forEach(b => b.classList.remove('selected'));
  if (choice === 'A') btns[0].classList.add('selected');
  else btns[1].classList.add('selected');
}

function react(type) {
  if (tg) tg.HapticFeedback?.impactOccurred('medium');
  if (type === 'drink') {
    sessionStats.drinks++;
    const msg = isEn ? '🍺 You did it!' : '🍺 Ти робив це!';
    tg?.showAlert?.(msg) || alert(msg);
  } else {
    sessionStats.clean++;
    const msg = isEn ? '😇 Clean!' : '😇 Чистий/чиста!';
    tg?.showAlert?.(msg) || alert(msg);
  }
}

function showSummary() {
  document.getElementById('stat-total').textContent = sessionStats.total;
  document.getElementById('stat-truths').textContent = sessionStats.truth;
  document.getElementById('stat-dares').textContent = sessionStats.dare;
  document.getElementById('stat-nevers').textContent = sessionStats.never;
  document.getElementById('stat-rathers').textContent = sessionStats.rather;

  // Fun title based on stats
  const titleIdx = Math.min(Math.floor(sessionStats.total / SUMMARY_INTERVAL) - 1, i18n.funTitles.length - 1);
  document.getElementById('summary-title').textContent = i18n.funTitles[titleIdx];

  // Play-depth signal. Added 2026-09-12 because the only depth event we had was
  // `pack_cta_view`, which is also the offer — so 0 of them over 180 days could
  // mean "nobody plays 20 rounds" OR "the gate is set wrong", and we could not
  // tell which. This fires at every summary (every 10 rounds), so the next read
  // can size the drop-off before anyone touches PACK_CTA_AFTER.
  try {
    gtag('event', 'party_game_summary', {
      rounds: sessionStats.total,
      surface: inTelegram ? 'telegram' : 'browser',
      lang: isEn ? 'en' : 'uk'
    });
  } catch (e) {}

  maybeShowPackCta();

  showScreen('summary');
  if (tg) tg.HapticFeedback?.notificationOccurred('success');
}

// Paid pack CTA — only after the player has actually played a while.
// Was 20 (second summary) until 2026-10-16. Depth read that night (funnel-read
// --days 35, 27 players): 7 reached round 10, only 2 reached round 20 — the
// drop-off sits between the first and second summary, so the 20-round gate hid
// the offer from 5 of the 7 players who played at all (pack_cta_view: 2 in 35 d).
// Now shown at the first summary. Re-read pack_cta_view/click 28 d later.
const PACK_CTA_AFTER = 10;
let packCtaSeen = false;

function maybeShowPackCta() {
  const box = document.getElementById('pack-cta');
  if (!box) return;
  // The pack ships in English only. Showing it on the Ukrainian UI would sell a
  // product the buyer can't use — the exact content/product mismatch we log about.
  if (!isEn || sessionStats.total < PACK_CTA_AFTER) { box.classList.remove('visible'); return; }
  box.classList.add('visible');
  if (!packCtaSeen) {
    packCtaSeen = true;
    try { gtag('event', 'pack_cta_view', { rounds: sessionStats.total, surface: inTelegram ? 'telegram' : 'browser' }); } catch (e) {}
  }
}

const PACK_URL = 'https://www.creem.io/payment/prod_7BxsYSlSSFWxMlAP7kuCl3'
               + '?utm_source=miniapp&utm_medium=summary&utm_campaign=telegram&utm_content=party_game&metadata%5Bsrc%5D=site-party-game';

// 2027-01-01: one iPhone player tapped this button 24 times in three sessions and
// nothing was bought. Our side hands Telegram the right link (checked with the iOS
// bridge emulated) and the checkout loads, so we could not tell whether the browser
// ever opened. Hence two things: after a tap a plain link + "copy" appear as a second
// way through, and one event says whether the player left the app within 5 s.
// On desktop the app stays visible when a browser opens, so read it for mobile only.
function openPack() {
  try { gtag('event', 'pack_cta_click', { rounds: sessionStats.total, surface: inTelegram ? 'telegram' : 'browser' }); } catch (e) {}
  watchCheckoutOpen();
  if (tg?.openLink) tg.openLink(PACK_URL); else window.open(PACK_URL, '_blank');
  document.getElementById('pack-fallback')?.classList.add('visible');
}

let checkoutWatch = null;
function watchCheckoutOpen() {
  if (checkoutWatch) return;              // one verdict per burst of taps
  const done = (name) => {
    document.removeEventListener('visibilitychange', onHide);
    clearTimeout(checkoutWatch);
    checkoutWatch = null;
    try { gtag('event', name, { surface: inTelegram ? 'telegram' : 'browser', platform: tg?.platform || 'none' }); } catch (e) {}
  };
  const onHide = () => { if (document.visibilityState === 'hidden') done('pack_checkout_left'); };
  document.addEventListener('visibilitychange', onHide);
  checkoutWatch = setTimeout(() => done('pack_checkout_stayed'), 5000);
}

function copyPackLink(btn) {
  const ok = () => { btn.textContent = 'Copied'; };
  const old = () => {
    const t = document.createElement('textarea');
    t.value = PACK_URL;
    document.body.appendChild(t);
    t.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (e) {}
    t.remove();
    if (copied) ok(); else btn.textContent = 'Hold the link above to copy it';
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(PACK_URL).then(ok, old); else old();
}

function continueGame() {
  showScreen('game');
  nextQuestion();
}

// Every share goes through t.me/share/url, inside Telegram too. The old
// in-Telegram path was switchInlineQuery(''), which pastes "@charlie_party_bot"
// and waits for the bot's inline answer — but the bot backend was switched off
// on 28.05, so the query times out and nothing is shared (measured 30.09:
// 10 s timeout twice, control @gif 50 results in 0.3 s). The question text built
// for that path was never used. Links point at the Mini App, not the bot's DM
// (a dead /start). startapp=share_* lands in party_game_open.source.
const APP_LINK = `https://t.me/${BOT_USERNAME}/partygame`;

function openShare(url, text, kind) {
  let shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}`;
  if (text) shareUrl += `&text=${encodeURIComponent(text)}`;
  try { gtag('event', 'party_game_share', { kind: kind, surface: inTelegram ? 'telegram' : 'browser' }); } catch (e) {}
  // Branch on initData, not on the method: telegram-web-app.js defines
  // openTelegramLink in a plain browser too, where it replaces the game tab.
  if (inTelegram && tg?.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
  } else {
    window.open(shareUrl, '_blank');
  }
}

function shareResults() {
  const userId = tg?.initDataUnsafe?.user?.id || '';
  const name = tg?.initDataUnsafe?.user?.first_name || (isEn ? 'Someone' : 'Хтось');

  let text = `🎲 ${name} ${i18n.played} ${sessionStats.total} ${i18n.rounds}\n`;
  if (sessionStats.truth) text += `🎯 ${sessionStats.truth} ${isEn ? 'truths' : 'правд'}\n`;
  if (sessionStats.dare) text += `🔥 ${sessionStats.dare} ${isEn ? 'dares' : 'дій'}\n`;
  if (sessionStats.never) text += `🍺 ${sessionStats.never} "${isEn ? 'never' : 'ніколи'}" (${i18n.confessions}: ${sessionStats.drinks})\n`;
  if (sessionStats.rather) text += `⚖️ ${sessionStats.rather} ${isEn ? 'tough choices' : 'складних виборів'}\n`;
  text += `\n${i18n.playToo}`;
  openShare(`${APP_LINK}?startapp=share_results`, text, 'results');
}

function shareBot() {
  const text = isEn ? '🎲 Play Truth or Dare with friends!' : '🎲 Грай у Правду чи Дію з друзями!';
  openShare(`${APP_LINK}?startapp=share_invite`, text, 'invite');
}

function shareQuestion() {
  let text = '';
  if (Array.isArray(currentQuestion)) {
    text = isEn ? `⚖️ Would you rather?\n🅰️ ${currentQuestion[0]}\n🅱️ ${currentQuestion[1]}`
                : `⚖️ Що б ти обрав?\n🅰️ ${currentQuestion[0]}\n🅱️ ${currentQuestion[1]}`;
  } else {
    text = currentQuestion;
  }
  openShare(`${APP_LINK}?startapp=share_question`, text, 'question');
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  showScreen('menu');
});
