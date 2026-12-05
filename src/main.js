import './style.css';
import { loadBooks, loadChapters } from './api.js';
import { renderMarkdown, esc } from './md.js';

const app = document.getElementById('app');

/* ---------- 기기에 저장하는 것: 읽기 설정, 읽은 위치 ---------- */

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

const FONT_SIZES = [17, 19, 22, 25];
const THEMES = { light: '#FBF8F3', sepia: '#F3E7D0', dark: '#16171B' };
const prefs = { size: 1, theme: 'light', ...store.get('prefs', {}) };
const progress = store.get('progress', {}); // { [bookId]: { ch, frac, done: [idx] } }

function applyPrefs() {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.style.setProperty('--fs', FONT_SIZES[prefs.size] + 'px');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEMES[prefs.theme]);
  store.set('prefs', prefs);
}
applyPrefs();

function bookProgress(book) {
  const p = progress[book.id];
  if (!p || !book.chapterCount) return 0;
  const doneCount = (p.done || []).length;
  if (doneCount >= book.chapterCount) return 1;
  return Math.min(1, (p.ch + p.frac) / book.chapterCount);
}

/* ---------- 책장 폴더 ---------- */

const FOLDERS = [
  { id: 'kids', title: '어린이', sub: '초등학생을 위한 동화', emoji: '🧸', tint: '#F0A93B' },
  { id: 'teen', title: '청소년', sub: '중학생 눈높이로 다시 쓴 이야기', emoji: '🌙', tint: '#5856C9' },
];
const folderOf = (book) => FOLDERS.find((f) => f.id === book.folder) || FOLDERS[0];
const folderBooks = (id) => books.filter((b) => folderOf(b).id === id);

/* ---------- 화면 전환 ---------- */

let books = null;
let focusBook = null; // 표지가 커지고 작아지는 전환의 대상
let cleanup = null;   // 읽기 화면이 걸어 둔 이벤트를 치우는 함수

function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (p[0] === 'f' && FOLDERS.some((f) => f.id === p[1])) return { name: 'folder', id: p[1] };
  if (p[0] === 'book' && p[1]) return { name: 'book', id: p[1] };
  if (p[0] === 'read' && p[1]) return { name: 'read', id: p[1], ch: Number(p[2]) || 0 };
  return { name: 'home' };
}

async function route() {
  const r = parseRoute();
  let draw;
  try {
    // 책장에 올 때마다 목록을 새로 받아서, 앱을 켜 둔 사이에 넣은 새 책도 바로 보이게 한다.
    if (r.name === 'home' || r.name === 'folder' || !books) books = await loadBooks();
    if (r.name === 'home') {
      draw = () => drawHome();
    } else if (r.name === 'folder') {
      draw = () => drawShelf(FOLDERS.find((f) => f.id === r.id));
    } else {
      let book = books.find((b) => b.id === r.id);
      if (!book) {
        books = await loadBooks();
        book = books.find((b) => b.id === r.id);
      }
      if (!book) { location.hash = '#/'; return; }
      const chapters = await loadChapters(book.id);
      focusBook = book.id;
      if (r.name === 'book') draw = () => drawBook(book, chapters);
      else draw = () => drawReader(book, chapters, Math.max(0, Math.min(chapters.length - 1, r.ch)));
    }
  } catch (err) {
    draw = () => drawError(err);
  }

  let ran = false;
  const run = () => {
    if (ran) return;
    ran = true;
    cleanup?.();
    cleanup = null;
    draw();
    window.scrollTo(0, 0);
  };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const firstScreen = !app.firstElementChild; // 처음 여는 화면은 전환할 이전 화면이 없다
  if (document.startViewTransition && !reduce && !document.hidden && !firstScreen) {
    const t = document.startViewTransition(run);
    t.ready.catch(() => run());
    t.finished.catch(() => run());
    // 전환이 시작되지 못하고 멈춰도 화면은 반드시 그린다.
    setTimeout(run, 600);
  } else run();
}

window.addEventListener('hashchange', route);
route();

/* ---------- 책장 ---------- */

function coverHTML(book, morph) {
  const style = `--c:${esc(book.cover_color)};${morph ? 'view-transition-name:cover;' : ''}`;
  const art = book.cover_image
    ? `<img class="cover-img" src="${esc(book.cover_image)}" alt="" />`
    : `<span class="cover-emoji">${esc(book.cover_emoji)}</span>`;
  return `<div class="cover" style="${style}">
    ${art}
    <span class="cover-title">${esc(book.title)}</span>
    <span class="cover-author">${esc(book.author)}</span>
    ${book.folder === 'teen' ? '<span class="edition">청소년판</span>' : ''}
  </div>`;
}

function drawHome() {
  const tiles = FOLDERS.map((f) => {
    const list = folderBooks(f.id);
    const minis = list.slice(0, 4).map((b) => b.cover_image
      ? `<img class="mini" src="${esc(b.cover_image)}" alt="" />`
      : `<span class="mini" style="--c:${esc(b.cover_color)}">${esc(b.cover_emoji)}</span>`).join('');
    const inside = list.length
      ? `<div class="minis">${minis}</div>`
      : `<div class="folder-empty"><span>${f.emoji}</span><small>곧 책이 들어와요</small></div>`;
    return `<a class="folder" href="#/f/${f.id}" style="--t:${f.tint}">
      <div class="folder-tile">${inside}${f.id === 'teen' ? '<span class="folder-badge">청소년판</span>' : ''}</div>
      <div class="folder-name"><strong>${esc(f.title)}</strong><span>${list.length ? `${list.length}권` : '준비 중'}</span></div>
      <p class="folder-sub">${esc(f.sub)}</p>
    </a>`;
  });
  app.innerHTML = `<main class="shelf">
    <header class="shelf-head">
      <h1>별빛서재</h1>
      <p>오늘은 어떤 이야기를 읽어 볼까?</p>
    </header>
    <div class="folders">${tiles.join('')}</div>
  </main>`;
}

function drawShelf(folder) {
  const items = folderBooks(folder.id).map((b) => {
    const pct = Math.round(bookProgress(b) * 100);
    const label = pct >= 100 ? '다 읽었어요' : pct > 0 ? `${pct}% 읽는 중` : `${b.chapterCount}개 이야기`;
    return `<a class="shelf-item" href="#/book/${encodeURIComponent(b.id)}" data-book="${esc(b.id)}">
      ${coverHTML(b, b.id === focusBook)}
      <div class="shelf-meta">
        <div class="meter"><i style="width:${pct}%"></i></div>
        <span>${label}</span>
      </div>
    </a>`;
  });
  app.innerHTML = `<main class="shelf">
    <a class="back" href="#/" aria-label="별빛서재로">‹ 별빛서재</a>
    <header class="shelf-head">
      <h1>${folder.emoji} ${esc(folder.title)}</h1>
      <p>${esc(folder.sub)}</p>
    </header>
    <div class="shelf-grid">${items.join('') || '<p class="empty">아직 책이 없어요. 곧 들어올 거예요!</p>'}</div>
  </main>`;

  // 누른 표지가 책 화면의 표지로 이어지도록 이름표를 옮겨 붙인다.
  app.querySelector('.shelf-grid').addEventListener('click', (e) => {
    const item = e.target.closest('.shelf-item');
    if (!item) return;
    app.querySelectorAll('.cover').forEach((c) => (c.style.viewTransitionName = ''));
    item.querySelector('.cover').style.viewTransitionName = 'cover';
  });
}

/* ---------- 책 소개 + 목차 ---------- */

function drawBook(book, chapters) {
  const p = progress[book.id];
  const done = new Set(p?.done || []);
  const finished = chapters.length > 0 && done.size >= chapters.length;
  const startCh = p && !finished ? p.ch : 0;
  const cta = finished ? '처음부터 다시 읽기' : p ? '이어서 읽기' : '읽기 시작';
  const id = encodeURIComponent(book.id);

  app.innerHTML = `<main class="book">
    <a class="back" href="#/f/${folderOf(book).id}" aria-label="책장으로">‹ ${esc(folderOf(book).title)}</a>
    <div class="book-hero">
      ${coverHTML(book, true)}
      <div class="book-info">
        <h1>${esc(book.title)}</h1>
        <p class="book-author">${esc(book.author)}</p>
        <p class="book-summary">${esc(book.summary)}</p>
        <a class="cta" href="#/read/${id}/${startCh}">${cta}</a>
      </div>
    </div>
    <h2 class="toc-head">차례</h2>
    <ol class="toc">
      ${chapters.map((c) => `<li>
        <a href="#/read/${id}/${c.idx}">
          <span class="toc-no">${c.idx + 1}</span>
          <span class="toc-title">${esc(c.title)}</span>
          <span class="toc-state">${done.has(c.idx) ? '✓' : p?.ch === c.idx ? '읽는 중' : ''}</span>
        </a>
      </li>`).join('')}
    </ol>
  </main>`;
}

/* ---------- 읽기 화면 ---------- */

function drawReader(book, chapters, chIdx) {
  const ch = chapters[chIdx];
  const id = encodeURIComponent(book.id);
  const hasNext = chIdx < chapters.length - 1;
  const end = hasNext
    ? `<p class="end-label">${chIdx + 1}장 끝</p>
       <a class="cta" href="#/read/${id}/${chIdx + 1}">다음 이야기 ›</a>
       <p class="end-next">${esc(chapters[chIdx + 1].title)}</p>`
    : `<p class="end-emoji">🎉</p>
       <p class="end-label">끝까지 다 읽었어요!</p>
       <a class="cta" href="#/f/${folderOf(book).id}">책장으로 돌아가기</a>`;

  app.innerHTML = `<section class="reader">
    <header class="bar">
      <a class="icon-btn" href="#/book/${id}" aria-label="차례로">‹</a>
      <div class="bar-title"><small>${esc(book.title)}</small><strong>${esc(ch.title)}</strong></div>
      <button class="icon-btn" id="aa" aria-label="글자와 배경 설정">가</button>
    </header>
    <div class="pager" id="pager">
      <article class="flow" id="flow">
        <h2 class="ch-title"><small>${chIdx + 1}장</small>${esc(ch.title)}</h2>
        ${renderMarkdown(ch.body)}
        <div class="ch-end">${end}<span id="tail"></span></div>
      </article>
      <div class="snaps" id="snaps"></div>
    </div>
    <footer class="foot">
      <div class="meter"><i id="fill"></i></div>
      <span id="pageno"></span>
    </footer>
    <div class="sheet" id="sheet" hidden>
      <div class="sheet-row">
        <button class="step" data-size="-1" aria-label="글자 작게">가<sub>−</sub></button>
        <span class="sheet-label">글자 크기</span>
        <button class="step big" data-size="1" aria-label="글자 크게">가<sub>+</sub></button>
      </div>
      <div class="sheet-row themes">
        ${Object.keys(THEMES).map((t) => `<button class="swatch" data-theme-pick="${t}" style="background:${THEMES[t]}" aria-label="배경 ${t}"></button>`).join('')}
      </div>
    </div>
  </section>`;

  const pager = app.querySelector('#pager');
  const flow = app.querySelector('#flow');
  const snaps = app.querySelector('#snaps');
  const tail = app.querySelector('#tail');
  const fill = app.querySelector('#fill');
  const pageno = app.querySelector('#pageno');
  const sheet = app.querySelector('#sheet');

  const saved = progress[book.id];
  let frac = saved?.ch === chIdx ? saved.frac : 0;
  let pw = 0;
  let pages = 1;
  let page = 0;

  // 화면 크기나 글자 크기가 바뀔 때마다 쪽을 다시 나눈다. 읽던 자리는 비율로 되찾는다.
  function layout() {
    pw = pager.clientWidth;
    if (!pw) return;
    const pad = Math.max(24, Math.round((pw - 680) / 2));
    pager.style.setProperty('--pw', pw + 'px');
    pager.style.setProperty('--pad', pad + 'px');
    const offset = tail.getBoundingClientRect().left - flow.getBoundingClientRect().left;
    pages = Math.max(1, Math.floor(offset / pw) + 1);
    snaps.style.width = pages * pw + 'px';
    snaps.innerHTML = '<i></i>'.repeat(pages);
    page = Math.min(pages - 1, Math.round(frac * pages));
    pager.scrollLeft = page * pw;
    paint();
  }

  function paint() {
    fill.style.width = ((page + 1) / pages) * 100 + '%';
    pageno.textContent = `${page + 1} / ${pages}`;
  }

  function save() {
    const p = (progress[book.id] ??= { ch: chIdx, frac: 0, done: [] });
    p.ch = chIdx;
    p.frac = frac;
    p.done ??= [];
    if (page === pages - 1 && !p.done.includes(chIdx)) p.done.push(chIdx);
    store.set('progress', progress);
  }

  function go(to) {
    const target = Math.max(0, Math.min(pages - 1, to));
    pager.scrollTo({ left: target * pw, behavior: 'smooth' });
  }

  let ticking = false;
  pager.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const now = Math.max(0, Math.min(pages - 1, Math.round(pager.scrollLeft / pw)));
      if (now === page) return;
      page = now;
      frac = page / pages;
      paint();
      save();
    });
  }, { passive: true });

  // 화면 양쪽 가장자리를 누르면 쪽이 넘어간다.
  pager.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    if (!sheet.hidden) { sheet.hidden = true; return; }
    const x = e.clientX - pager.getBoundingClientRect().left;
    if (x < pw * 0.3) go(page - 1);
    else if (x > pw * 0.7) go(page + 1);
  });

  const onKey = (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(page + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(page - 1); }
  };
  window.addEventListener('keydown', onKey);

  app.querySelector('#aa').addEventListener('click', () => (sheet.hidden = !sheet.hidden));
  sheet.addEventListener('click', (e) => {
    const step = e.target.closest('[data-size]');
    const theme = e.target.closest('[data-theme-pick]');
    if (step) {
      prefs.size = Math.max(0, Math.min(FONT_SIZES.length - 1, prefs.size + Number(step.dataset.size)));
      applyPrefs();
      layout();
    }
    if (theme) {
      prefs.theme = theme.dataset.themePick;
      applyPrefs();
    }
  });

  const observer = new ResizeObserver(layout);
  observer.observe(pager);
  // 그림이 늦게 도착하면 쪽 길이가 바뀌므로 다시 나눈다.
  flow.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', layout, { once: true });
  });
  layout();
  save();

  cleanup = () => {
    observer.disconnect();
    window.removeEventListener('keydown', onKey);
  };
}

/* ---------- 오류 ---------- */

function drawError(err) {
  app.innerHTML = `<main class="error">
    <p class="end-emoji">🌧️</p>
    <h1>책을 불러오지 못했어요</h1>
    <p>인터넷 연결을 확인하고 다시 해 볼까요?</p>
    <button class="cta" id="retry">다시 시도</button>
    <p class="error-detail">${esc(err?.message || err)}</p>
  </main>`;
  app.querySelector('#retry').addEventListener('click', () => { books = null; route(); });
}
