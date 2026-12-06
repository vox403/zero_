const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const state = { scene: 'landing', token: 0, transitioning: false, selected: null, view: 'home', listScroll: 0 };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isCurrent = (token) => token === state.token;
const normalize = (text) => text.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase('ko');
const normalizedNames = new Map(names.map((name) => [normalize(name), name]));
const orderedNames = [...names].sort(new Intl.Collator('ko-KR').compare);

class TerminalAudio {
  constructor() {
    try { this.muted = localStorage.getItem('zero-sound-muted') === 'true'; }
    catch { this.muted = false; }
    this.active = false;
    this.blocked = false;
    this.context = null;
    this.master = null;
    this.fadeToken = 0;
    this.music = new Audio('./assets/Encounter.mp3');
    this.music.loop = true;
    this.music.preload = 'auto';
    this.music.volume = 0;
    this.music.muted = this.muted;
    this.effects = {
      error: new Audio('./assets/Error_s.mp3'),
      static: new Audio('./assets/static.mp3'),
    };
    this.effectTimers = new Map();
    Object.values(this.effects).forEach((sound) => { sound.preload = 'auto'; sound.muted = this.muted; });
    this.updateControls();
  }

  prepareContext() {
    try {
      if (!this.context) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.context.destination);
        const length = Math.floor(this.context.sampleRate * 0.026);
        this.keyBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
        const data = this.keyBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.12));
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch {  }
  }

  playMusic() {
    if (!this.active || document.hidden) return;
    this.music.play().then(() => { this.blocked = false; this.updateControls(); $('sound-notice').hidden = true; }).catch(() => {
      if (!this.muted && this.active) {
        this.blocked = true;
        this.updateControls();
        $('sound-notice').hidden = false;
        clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => { $('sound-notice').hidden = true; }, 7000);
      }
    });
  }

  begin() {
    this.active = true;
    this.prepareContext();
    this.music.currentTime = 0;
    this.music.volume = 0;
    this.playMusic();
  }

  fadeTo(target, duration = 800) {
    const token = ++this.fadeToken;
    const initial = this.music.volume;
    const started = performance.now();
    return new Promise((resolve) => {
      const frame = (now) => {
        if (token !== this.fadeToken) { resolve(); return; }
        const progress = Math.min(1, (now - started) / duration);
        this.music.volume = Math.max(0, Math.min(1, initial + (target - initial) * progress));
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  async stop() {
    this.active = false;
    this.blocked = false;
    this.updateControls();
    $('sound-notice').hidden = true;
    Object.values(this.effects).forEach((sound) => sound.pause());
    for (const timer of this.effectTimers.values()) clearTimeout(timer);
    await this.fadeTo(0, 500);
    if (!this.active) { this.music.pause(); this.music.currentTime = 0; }
  }

  toggle() {
    if (this.blocked && !this.muted && this.active) {
      this.prepareContext();
      this.playMusic();
      return;
    }
    this.muted = !this.muted;
    try { localStorage.setItem('zero-sound-muted', String(this.muted)); } catch {  }
    this.music.muted = this.muted;
    Object.values(this.effects).forEach((sound) => { sound.muted = this.muted; });
    this.prepareContext();
    if (this.master && this.context) this.master.gain.setValueAtTime(this.muted ? 0 : 1, this.context.currentTime);
    if (!this.muted && this.active) this.playMusic();
    $('sound-notice').hidden = true;
    this.updateControls();
  }

  updateControls() {
    document.body.classList.toggle('muted', this.muted);
    const label = this.blocked && !this.muted ? '소리 재생' : this.muted ? '소리 켜기' : '소리 끄기';
    ['sound-toggle', 'tablet-sound'].forEach((id) => {
      $(id).setAttribute('aria-label', label);
      $(id).setAttribute('title', label);
      $(id).setAttribute('aria-pressed', String(this.muted));
    });
  }

  key() {
    if (this.muted || !this.context || this.context.state !== 'running' || !this.keyBuffer) return;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.keyBuffer;
    source.playbackRate.value = 0.8 + Math.random() * 0.6;
    filter.type = 'bandpass';
    filter.frequency.value = 1400 + Math.random() * 1800;
    filter.Q.value = 0.65;
    gain.gain.value = 0.22;
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start();
  }

  effect(name, volume = 0.15, length = null) {
    if (this.muted || document.hidden) return;
    const sound = this.effects[name];
    if (!sound) return;
    clearTimeout(this.effectTimers.get(name));
    sound.pause();
    sound.currentTime = 0;
    sound.volume = volume;
    sound.play().catch(() => {});
    if (length) this.effectTimers.set(name, setTimeout(() => { sound.pause(); }, length));
  }
}

const sound = new TerminalAudio();
['sound-toggle', 'tablet-sound'].forEach((id) => $(id).addEventListener('click', () => sound.toggle()));

function showScene(name) {
  document.querySelectorAll('.scene').forEach((scene) => { scene.hidden = scene.id !== name; });
  document.body.dataset.scene = name;
  state.scene = name;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function typeLine(element, text, token, speed = 75) {
  element.textContent = '';
  if (reduceMotion.matches) { element.textContent = text; return isCurrent(token); }
  for (const character of Array.from(text)) {
    if (!isCurrent(token)) return false;
    element.textContent += character;
    if (character.trim()) sound.key();
    const extra = /[,，.。…]/u.test(character) ? 170 : 0;
    await pause(speed + Math.random() * 20 + extra);
  }
  return isCurrent(token);
}

async function showDiscovery(token, instant = false) {
  if (!isCurrent(token)) return;
  $('device-stage').classList.remove('awakening');
  $('choices').hidden = true;
  $('discovery-typed').textContent = '';
  $('inspect-button').disabled = false;
  $('leave-button').disabled = false;
  showScene('discovery');
  $('blackout').classList.remove('active');
  const line = '당신은 제로의 태블릿을 주웠습니다.';
  if (instant) $('discovery-typed').textContent = line;
  else {
    await pause(450);
    if (!isCurrent(token)) return;
    if (!await typeLine($('discovery-typed'), line, token, 43)) return;
    await pause(300);
  }
  if (!isCurrent(token)) return;
  $('choices').hidden = false;
  state.transitioning = false;
  $('discovery-line').focus({ preventScroll: true });
}

async function startExperience() {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  sound.begin();
  $('blackout').classList.add('active');
  await pause(reduceMotion.matches ? 200 : 650);
  if (!isCurrent(token)) return;
  $('intro-typed').textContent = '';
  $('intro-line').classList.remove('fading');
  showScene('intro');
  await pause(reduceMotion.matches ? 200 : 650);
  if (!isCurrent(token)) return;
  $('blackout').classList.remove('active');
  sound.music.currentTime = 0;
  sound.fadeTo(0.3, 1000);
  await pause(250);
  if (!isCurrent(token)) return;
  if (!await typeLine($('intro-typed'), '「 2090년, 우리는 아직 죽지 않았다. 」', token, 84)) return;
  await pause(1900);
  if (!isCurrent(token)) return;
  $('intro-line').classList.add('fading');
  await pause(reduceMotion.matches ? 200 : 950);
  if (!isCurrent(token)) return;
  await showDiscovery(token);
}

$('start-button').addEventListener('click', startExperience);
$('skip-intro').addEventListener('click', () => {
  if (state.scene !== 'intro') return;
  const token = ++state.token;
  sound.fadeTo(0.3, 500);
  showDiscovery(token, true);
});

async function returnToStart() {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  $('blackout').classList.add('active');
  sound.stop();
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  resetTablet();
  await pause(reduceMotion.matches ? 200 : 750);
  if (!isCurrent(token)) return;
  showScene('landing');
  $('boot-flare').classList.remove('active');
  $('device-stage').classList.remove('awakening');
  await pause(300);
  if (!isCurrent(token)) return;
  $('blackout').classList.remove('active');
  state.transitioning = false;
  $('start-button').focus({ preventScroll: true });
}
$('leave-button').addEventListener('click', returnToStart);
$('shutdown-button').addEventListener('click', returnToStart);

function interference() {
  if (reduceMotion.matches) return;
  $('interference').classList.remove('active');
  requestAnimationFrame(() => { $('interference').classList.add('active'); });
}

$('inspect-button').addEventListener('click', async () => {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  $('inspect-button').disabled = true;
  $('leave-button').disabled = true;
  $('device-stage').classList.add('awakening');
  sound.key();
  sound.effect('static', 0.065, 750);
  await pause(reduceMotion.matches ? 300 : 1200);
  if (!isCurrent(token)) return;
  $('boot-flare').classList.add('active');
  await pause(reduceMotion.matches ? 100 : 700);
  if (!isCurrent(token)) return;
  showScene('desktop');
  $('boot-flare').classList.remove('active');
  interference();
  await pause(350);
  if (!isCurrent(token)) return;
  state.transitioning = false;
  $('archive-button').focus({ preventScroll: true });
});

function updateClock() {
  const now = new Date();
  const hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  $('tablet-time').textContent = hours + ':' + minutes;
  $('tablet-time').dateTime = String(hours).padStart(2, '0') + ':' + minutes;
  $('tablet-time').setAttribute('aria-label', '현재 시각 ' + hours + '시 ' + Number(minutes) + '분');
}

function isPlaceholder(text) {
  const value = text.normalize('NFKC').replace(/\s+/gu, '');
  return /^(?:수정|작성|준비|작업)중(?:입니다|이에요)?[.!…]*$/u.test(value)
    || /^\(.*(?:수정|작성|업데이트)예정.*\)$/u.test(value)
    || /^(?:수정|작성|업데이트)예정(?:입니다)?[.!…]*$/u.test(value);
}

function getRecordParagraphs(name) {
  const value = entries[name];
  const paragraphs = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return paragraphs.filter((text) => typeof text === 'string' && text.trim() && !isPlaceholder(text));
}

function getMatches(query) {
  const key = normalize(query);
  if (!key) return [...orderedNames];
  const filtered = orderedNames.filter((name) => normalize(name).includes(key));
  const exact = normalizedNames.get(key);
  return exact ? [exact, ...filtered.filter((name) => name !== exact)] : filtered;
}

function makeIcon(className, viewBox, markup) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('class', className);
  icon.setAttribute('viewBox', viewBox);
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = markup;
  return icon;
}

function makeFileIcon(locked) {
  const paper = '<path d="M7 1h20l10 10v34a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4Z" fill="currentColor"/><path d="M27 1v10h10" fill="#88888f"/><path d="M11 21h17M11 27h17M11 33h12" fill="none" stroke="#171719" stroke-width="1.5" opacity=".48"/>';
  const lock = locked ? '<rect x="23" y="33" width="17" height="14" rx="2.5" fill="#18181b" stroke="#888890" stroke-width="1.2"/><path d="M27 33v-4a4.5 4.5 0 0 1 9 0v4" fill="none" stroke="#888890" stroke-width="1.5"/><circle cx="31.5" cy="39" r="1.5" fill="#888890"/>' : '';
  return makeIcon('file-icon', '0 0 44 50', paper + lock);
}

function makeTrailingIcon(locked) {
  return locked
    ? makeIcon('file-trailing', '0 0 24 24', '<rect x="5" y="10" width="14" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 10V6a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="15" r="1.2" fill="currentColor"/>')
    : makeIcon('file-trailing', '0 0 24 24', '<path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
}

function renderFileList(query = $('name-search').value) {
  const filtered = getMatches(query);
  const fragment = document.createDocumentFragment();
  for (const name of filtered) {
    const locked = getRecordParagraphs(name).length === 0;
    const item = document.createElement('li');
    item.className = 'file-list-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'file-row ' + (locked ? 'is-locked' : 'is-available');
    button.dataset.name = name;
    button.dataset.locked = String(locked);
    button.setAttribute('aria-label', name + (locked ? ', 잠긴 파일' : ', 기록 열기'));
    const label = document.createElement('span');
    label.className = 'file-name';
    label.textContent = name;
    button.append(makeFileIcon(locked), label, makeTrailingIcon(locked));
    item.append(button);
    fragment.append(item);
  }
  $('file-list').replaceChildren(fragment);
  $('file-list').hidden = filtered.length === 0;
  $('list-empty').hidden = filtered.length > 0;
  $('clear-search').hidden = $('name-search').value.length === 0;
  $('search-status').textContent = filtered.length ? filtered.length + '개의 파일' : '일치하는 기록이 없습니다.';
  return filtered;
}

function showTabletHome(focus = true) {
  if (state.view === 'list') state.listScroll = $('file-list').scrollTop;
  state.view = 'home';
  $('tablet-home').hidden = false;
  $('records-app').hidden = true;
  if (focus) $('archive-button').focus({ preventScroll: true });
}

function resetTablet() {
  state.selected = null;
  state.listScroll = 0;
  $('name-search').value = '';
  $('record-body').replaceChildren();
  $('record-name').textContent = '';
  renderFileList();
  $('file-list').scrollTop = 0;
  showTabletHome(false);
}

function showFileList(restoreFocus = true) {
  state.view = 'list';
  $('tablet-home').hidden = true;
  $('records-app').hidden = false;
  $('files-list-view').hidden = false;
  $('record-reader').hidden = true;
  $('files-back').setAttribute('aria-label', '태블릿 홈으로');
  $('file-list').scrollTop = state.listScroll;
  $('search-status').textContent = $('file-list').querySelectorAll('.file-row').length + '개의 파일';
  if (restoreFocus) {
    const previous = Array.from($('file-list').querySelectorAll('.file-row')).find((button) => button.dataset.name === state.selected);
    (previous || $('files-back')).focus({ preventScroll: true });
  }
}

function openFiles() {
  if (state.transitioning) return;
  sound.key();
  renderFileList();
  showFileList(false);
  $('files-back').focus({ preventScroll: true });
}

let errorReturnFocus = null;

function openError(kind, name, source = document.activeElement) {
  if ($('error-dialog').open) return;
  errorReturnFocus = source;
  $('error-title').textContent = '경고!';
  $('error-message').textContent = kind === 'locked' ? '잠긴 파일입니다.' : '기록을 찾을 수 없습니다.';
  $('error-query').textContent = name;
  $('error-dialog').classList.add('is-glitching');
  $('error-dialog').showModal();
  sound.effect('error', 0.2);
  interference();
}

function closeError() {
  $('error-dialog').close();
  $('error-dialog').classList.remove('is-glitching');
  sound.effects.error.pause();
  if (errorReturnFocus instanceof HTMLElement && errorReturnFocus.isConnected && !errorReturnFocus.closest('[hidden]')) {
    errorReturnFocus.focus({ preventScroll: true });
  } else if (state.view === 'list') {
    $('files-back').focus({ preventScroll: true });
  }
  errorReturnFocus = null;
}

function openRecord(name, source = document.activeElement) {
  const canonical = normalizedNames.get(normalize(name));
  if (!canonical) return;
  const paragraphs = getRecordParagraphs(canonical);
  if (!paragraphs.length) {
    openError('locked', canonical, source);
    return;
  }
  state.listScroll = $('file-list').scrollTop;
  state.selected = canonical;
  state.view = 'reader';
  $('record-name').textContent = canonical;
  const fragment = document.createDocumentFragment();
  for (const paragraph of paragraphs) {
    const p = document.createElement('p');
    p.textContent = paragraph;
    fragment.append(p);
  }
  $('record-body').replaceChildren(fragment);
  $('files-list-view').hidden = true;
  $('record-reader').hidden = false;
  $('files-back').setAttribute('aria-label', '기록 목록으로');
  $('search-status').textContent = canonical + '의 기록을 열었습니다.';
  $('record-reader').scrollTop = 0;
  $('name-search').blur();
  $('record-name').focus({ preventScroll: true });
  sound.key();
}

$('archive-button').addEventListener('click', openFiles);
$('files-back').addEventListener('click', () => {
  if (state.view === 'reader') showFileList();
  else showTabletHome();
});
$('files-close').addEventListener('click', () => showTabletHome());
$('tablet-home-button').addEventListener('click', () => showTabletHome());
$('file-list').addEventListener('click', (event) => {
  const button = event.target.closest('.file-row');
  if (button) openRecord(button.dataset.name, button);
});

let composing = false;
$('name-search').addEventListener('compositionstart', () => { composing = true; });
$('name-search').addEventListener('compositionend', () => { composing = false; });
$('name-search').addEventListener('input', () => {
  state.selected = null;
  state.listScroll = 0;
  renderFileList();
  $('file-list').scrollTop = 0;
});
$('clear-search').addEventListener('click', () => {
  $('name-search').value = '';
  state.selected = null;
  state.listScroll = 0;
  renderFileList();
  $('file-list').scrollTop = 0;
  $('name-search').focus();
});
$('name-search').addEventListener('keydown', (event) => {
  if (event.isComposing || composing) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    $('file-list').querySelector('button')?.focus();
  } else if (event.key === 'Escape' && $('name-search').value) {
    event.preventDefault();
    event.stopPropagation();
    $('clear-search').click();
  }
});
$('file-list').addEventListener('keydown', (event) => {
  const buttons = Array.from($('file-list').querySelectorAll('button'));
  const current = buttons.indexOf(document.activeElement);
  if (current < 0) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    buttons[Math.min(current + 1, buttons.length - 1)].focus();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    (current === 0 ? $('name-search') : buttons[current - 1]).focus();
  } else if (event.key === 'Home') {
    event.preventDefault();
    buttons[0].focus();
  } else if (event.key === 'End') {
    event.preventDefault();
    buttons[buttons.length - 1].focus();
  }
});
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (composing) return;
  const query = $('name-search').value.trim();
  const filtered = renderFileList(query);
  if (!normalize(query)) {
    $('name-search').focus();
    return;
  }
  const exact = normalizedNames.get(normalize(query));
  if (exact) { openRecord(exact, $('name-search')); return; }
  if (filtered.length === 1) { openRecord(filtered[0], $('name-search')); return; }
  if (filtered.length > 1) {
    $('search-status').textContent = filtered.length + '개의 파일이 있습니다. 이름을 선택해 주세요.';
    $('file-list').querySelector('button')?.focus();
    return;
  }
  openError('missing', query, $('name-search'));
});

document.querySelectorAll('[data-close="error-dialog"]').forEach((button) => button.addEventListener('click', closeError));
$('error-dialog').addEventListener('cancel', (event) => { event.preventDefault(); closeError(); });
$('error-dialog').addEventListener('click', (event) => {
  if (event.target !== $('error-dialog')) return;
  const rect = $('error-dialog').getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeError();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.isComposing || composing || state.scene !== 'desktop' || $('error-dialog').open) return;
  if (state.view === 'reader') { event.preventDefault(); showFileList(); }
  else if (state.view === 'list') { event.preventDefault(); showTabletHome(); }
});

updateClock();
setInterval(updateClock, 15000);
renderFileList();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    sound.music.pause();
    Object.values(sound.effects).forEach((effect) => effect.pause());
  } else if (sound.active) sound.playMusic();
});
window.addEventListener('pagehide', () => {
  sound.music.pause();
  Object.values(sound.effects).forEach((effect) => effect.pause());
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted && sound.active) sound.playMusic();
});

