(() => {
  const STORAGE_KEY = 'hangul_quest_state_v2';
  const PACES = {
    casual: { key: 'casual', label: 'Casual', desc: '10/ch', nouns: 5, verbs: 3, adjs: 2 },
    standard: { key: 'standard', label: 'Standard', desc: '20/ch', nouns: 10, verbs: 6, adjs: 4 },
    intensive: { key: 'intensive', label: 'Intensive', desc: '30/ch', nouns: 15, verbs: 9, adjs: 6 }
  };

  const CHO_ROM = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
  const JUNG_ROM = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'];
  const JONG_ROM = ['','k','k','k','n','n','n','t','l','k','m','l','l','l','l','l','m','p','p','t','t','ng','t','t','k','t','p','t'];
  const LIAISON = { 1: 'g', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b', 19: 's', 21: 'ng' };

  const state = {
    tab: 'learn',
    pace: 'standard',
    showRom: true,
    speechRate: 0.92,
    xp: 0,
    streak: 1,
    lastStudyDate: '',
    mastery: {},
    completedLevels: {},
    customWords: [],
    vaultFilter: 'all',
    vaultSearch: '',
    vaultLimit: 60,
    chapterPage: 0,
    allWords: [],
    nouns: [],
    verbs: [],
    adjs: [],
    wordMap: new Map(),
    session: null,
    koVoice: null,
    recognition: null
  };

  let cachedBaseData = { nouns: [], verbs: [], adjs: [] };

  function decompose(ch) {
    const code = ch.charCodeAt(0) - 0xAC00;
    return [Math.floor(code / 588), Math.floor((code % 588) / 28), code % 28];
  }

  function compose(cho, jung, jong) {
    return String.fromCharCode(0xAC00 + cho * 588 + jung * 28 + jong);
  }

  function isHangulSyllable(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return c >= 0xAC00 && c <= 0xD7A3;
  }

  function hasBatchim(word) {
    if (!word) return false;
    const last = word[word.length - 1];
    if (!isHangulSyllable(last)) return false;
    return (last.charCodeAt(0) - 0xAC00) % 28 !== 0;
  }

  function romanizeKo(text) {
    const chars = Array.from(text || '');
    let out = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (isHangulSyllable(ch)) {
        const [cho, jung, jong] = decompose(ch);
        let f = JONG_ROM[jong];
        if (i + 1 < chars.length && isHangulSyllable(chars[i + 1])) {
          const [ncho] = decompose(chars[i + 1]);
          if (ncho === 11 && LIAISON[jong]) f = LIAISON[jong];
        }
        out += CHO_ROM[cho] + JUNG_ROM[jung] + f;
      } else {
        out += ch;
      }
    }
    return out;
  }

  function isBrightVowel(jung) {
    return jung === 0 || jung === 2 || jung === 8 || jung === 12;
  }

  function conjugateKorean(dictForm, irr = '') {
    if (!dictForm || !dictForm.endsWith('다')) {
      return { yo: dictForm || '', nida: dictForm || '', nikka: dictForm || '', yoRule: '', nidaRule: '' };
    }
    const stem = dictForm.slice(0, -1);
    const last = stem[stem.length - 1];
    const prefix = stem.slice(0, -1);
    const [cho, jung, jong] = decompose(last);

    let nida = '';
    let nikka = '';
    let nidaRule = '';

    if (jong === 8) {
      const nl = compose(cho, jung, 17);
      nida = prefix + nl + '니다';
      nikka = prefix + nl + '니까?';
      nidaRule = `ㄹ-stem drops ㄹ before ㅂ: ${stem} → ${nida} / ${nikka}`;
    } else if (jong === 0) {
      const nl = compose(cho, jung, 17);
      nida = prefix + nl + '니다';
      nikka = prefix + nl + '니까?';
      nidaRule = `No final consonant on '${last}': attach ㅂ니다 / ㅂ니까? → ${nida}`;
    } else {
      nida = stem + '습니다';
      nikka = stem + '습니까?';
      nidaRule = `Final consonant on '${last}': attach 습니다 / 습니까? → ${nida}`;
    }

    let yo = '';
    let yoRule = '';

    if (dictForm.endsWith('하다') || irr === 'hada') {
      yo = stem.slice(0, -1) + '해요';
      yoRule = `하다 rule: 하 changes to 해 + 요 → ${yo}`;
    } else if (irr === 'b_o') {
      yo = prefix + compose(cho, jung, 0) + '와요';
      yoRule = `ㅂ-irregular (와요): drop ㅂ from '${last}', add 와요 → ${yo}`;
    } else if (irr === 'b') {
      yo = prefix + compose(cho, jung, 0) + '워요';
      yoRule = `ㅂ-irregular: drop ㅂ from '${last}', add 우 + 어요 (워요) → ${yo}`;
    } else if (irr === 'd') {
      const bright = isBrightVowel(jung);
      const ending = bright ? '아요' : '어요';
      yo = prefix + compose(cho, jung, 8) + ending;
      yoRule = `ㄷ-irregular: ㄷ changes to ㄹ before vowel + ${ending} → ${yo}`;
    } else if (irr === 's') {
      const bright = isBrightVowel(jung);
      const ending = bright ? '아요' : '어요';
      yo = prefix + compose(cho, jung, 0) + ending;
      yoRule = `ㅅ-irregular: drop ㅅ before vowel + ${ending} → ${yo}`;
    } else if (irr === 'h') {
      const newJung = (jung === 2 || jung === 6) ? 3 : 1;
      yo = prefix + compose(cho, newJung, 0) + '요';
      yoRule = `ㅎ-irregular: drop ㅎ and merge vowel into 애/얘 → ${yo}`;
    } else if (irr === 'reu' && prefix.length > 0) {
      const prev = prefix[prefix.length - 1];
      const [pcho, pjung] = decompose(prev);
      const bright = isBrightVowel(pjung);
      const tail = bright ? '라요' : '러요';
      yo = prefix.slice(0, -1) + compose(pcho, pjung, 8) + tail;
      yoRule = `르-irregular: drop ㅡ, add ㄹ to '${prev}', attach ${tail} → ${yo}`;
    } else if (irr === 'eu' || (jung === 18 && jong === 0)) {
      let bright = false;
      if (prefix.length > 0 && isHangulSyllable(prefix[prefix.length - 1])) {
        const [, pjung] = decompose(prefix[prefix.length - 1]);
        bright = isBrightVowel(pjung);
      }
      yo = prefix + compose(cho, bright ? 0 : 4, 0) + '요';
      yoRule = `ㅡ-drop rule: drop ㅡ and attach ${bright ? '아' : '어'} → ${yo}`;
    } else if (jong === 0) {
      if ([0, 1, 2, 4, 5, 6].includes(jung)) {
        yo = stem + '요';
        yoRule = `Open vowel on '${last}' merges with 아/어 → ${yo}`;
      } else if (jung === 8) {
        yo = prefix + compose(cho, 9, 0) + '요';
        yoRule = `Vowel ㅗ + 아 contracts to ㅘ → ${yo}`;
      } else if (jung === 13) {
        yo = prefix + compose(cho, 14, 0) + '요';
        yoRule = `Vowel ㅜ + 어 contracts to ㅝ → ${yo}`;
      } else if (jung === 20) {
        yo = prefix + compose(cho, 6, 0) + '요';
        yoRule = `Vowel ㅣ + 어 contracts to ㅕ → ${yo}`;
      } else if (jung === 11) {
        yo = prefix + compose(cho, 10, 0) + '요';
        yoRule = `Vowel ㅚ + 어 contracts to ㅙ → ${yo}`;
      } else {
        yo = stem + '어요';
        yoRule = `Attach 어요 to '${stem}' → ${yo}`;
      }
    } else {
      const bright = isBrightVowel(jung);
      const ending = bright ? '아요' : '어요';
      yo = stem + ending;
      yoRule = `Stem vowel is ${bright ? 'bright (ㅏ/ㅑ/ㅗ)' : 'dark (other)'}: attach ${ending} → ${yo}`;
    }

    return { yo, nida, nikka, yoRule, nidaRule };
  }

  function enrichWord(raw, pos) {
    const ko = (raw.ko || '').trim();
    const en = (raw.en || '').trim();
    const rom = raw.rom || romanizeKo(ko);
    const irr = raw.irr || '';
    const conj = (pos === 'verb' || pos === 'adj') ? conjugateKorean(ko, irr) : null;
    const b = hasBatchim(ko);

    let usage = raw.usage || '';
    if (!usage) {
      if (pos === 'noun') {
        usage = `Noun (${b ? 'ends in consonant' : 'ends in vowel'}): pairs with ${b ? '은' : '는'} (topic), ${b ? '이' : '가'} (subject), and ${b ? '을' : '를'} (object).`;
      } else if (pos === 'verb') {
        usage = `Action verb: ${conj.yoRule}.`;
      } else {
        usage = `Descriptive verb (adjective): conjugates like a verb and pairs with 이/가. ${conj.yoRule}.`;
      }
    }

    let ex = raw.ex || '';
    let exEn = raw.exEn || '';
    if (!ex) {
      if (pos === 'noun') {
        ex = `여기에 ${ko}${b ? '이' : '가'} 있어요.`;
        exEn = `There is ${en.split(',')[0].trim()} here.`;
      } else if (pos === 'verb') {
        ex = `저는 오늘 ${conj.yo}.`;
        exEn = `Today I ${en.split(',')[0].replace(/^to\s+/i, '').trim()}.`;
      } else {
        ex = `이것이 정말 ${conj.yo}.`;
        exEn = `This is really ${en.split(',')[0].replace(/^to be\s+/i, '').trim()}.`;
      }
    }

    return { id: `${pos}_${ko}`, ko, rom, en, pos, irr, usage, ex, exEn, conj };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.pace && PACES[parsed.pace]) state.pace = parsed.pace;
        if (typeof parsed.showRom === 'boolean') state.showRom = parsed.showRom;
        if (typeof parsed.speechRate === 'number') state.speechRate = parsed.speechRate;
        if (typeof parsed.xp === 'number') state.xp = parsed.xp;
        if (typeof parsed.streak === 'number') state.streak = parsed.streak;
        if (typeof parsed.lastStudyDate === 'string') state.lastStudyDate = parsed.lastStudyDate;
        if (parsed.mastery && typeof parsed.mastery === 'object') state.mastery = parsed.mastery;
        if (parsed.completedLevels && typeof parsed.completedLevels === 'object') state.completedLevels = parsed.completedLevels;
        if (Array.isArray(parsed.customWords)) state.customWords = parsed.customWords;
      }
    } catch (e) {}
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        pace: state.pace,
        showRom: state.showRom,
        speechRate: state.speechRate,
        xp: state.xp,
        streak: state.streak,
        lastStudyDate: state.lastStudyDate,
        mastery: state.mastery,
        completedLevels: state.completedLevels,
        customWords: state.customWords
      }));
    } catch (e) {}
  }

  function touchStreak() {
    const today = todayStr();
    if (state.lastStudyDate === today) return;
    if (state.lastStudyDate) {
      const prev = new Date(state.lastStudyDate + 'T00:00:00');
      const now = new Date(today + 'T00:00:00');
      const diff = Math.round((now - prev) / 86400000);
      state.streak = diff === 1 ? state.streak + 1 : 1;
    } else {
      state.streak = 1;
    }
    state.lastStudyDate = today;
  }

  function getMastery(word) {
    return state.mastery[word.ko] || { level: 0, correct: 0, wrong: 0, lastSeen: 0 };
  }

  function getMasteryLabel(word) {
    const m = getMastery(word);
    if (m.level >= 3) return { text: 'Mastered', cls: 'status-mastered' };
    if (m.level >= 1) return { text: 'Learning', cls: 'status-learning' };
    return { text: 'New', cls: 'status-new' };
  }

  function recordWordResult(word, ok, promoteMin = 1) {
    const m = getMastery(word);
    m.lastSeen = Date.now();
    if (ok) {
      m.correct += 1;
      m.level = Math.min(4, Math.max(m.level + 1, promoteMin));
      state.xp += 10;
    } else {
      m.wrong += 1;
      m.level = Math.max(1, m.level - 1);
    }
    state.mastery[word.ko] = m;
    touchStreak();
    saveState();
    updateTopbar();
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function initVoices() {
    if (!('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      state.koVoice =
        voices.find(v => v.lang === 'ko-KR' && /yuna|sora|google|apple/i.test(v.name)) ||
        voices.find(v => v.lang && v.lang.toLowerCase().startsWith('ko')) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  function speakKo(text, slow = false) {
    if (!('speechSynthesis' in window)) {
      showToast('Speech audio not supported in this browser');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      u.rate = slow ? 0.62 : state.speechRate;
      if (state.koVoice) u.voice = state.koVoice;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function rebuildWordLists(baseNouns, baseVerbs, baseAdjs) {
    const seen = new Set();
    const nouns = [];
    const verbs = [];
    const adjs = [];

    const addItem = (item, pos) => {
      if (!item || !item.ko || seen.has(`${pos}_${item.ko}`)) return;
      seen.add(`${pos}_${item.ko}`);
      const enriched = enrichWord(item, pos);
      if (pos === 'noun') nouns.push(enriched);
      else if (pos === 'verb') verbs.push(enriched);
      else adjs.push(enriched);
    };

    baseNouns.forEach(w => addItem(w, 'noun'));
    baseVerbs.forEach(w => addItem(w, 'verb'));
    baseAdjs.forEach(w => addItem(w, 'adj'));
    state.customWords.forEach(w => addItem(w, w.pos || 'noun'));

    state.nouns = nouns;
    state.verbs = verbs;
    state.adjs = adjs;
    state.allWords = [...nouns, ...verbs, ...adjs];
    state.wordMap = new Map(state.allWords.map(w => [w.id, w]));
  }

  function buildChapters() {
    const cfg = PACES[state.pace];
    const totalCh = Math.max(
      Math.ceil(state.nouns.length / cfg.nouns),
      Math.ceil(state.verbs.length / cfg.verbs),
      Math.ceil(state.adjs.length / cfg.adjs)
    );
    const items = [];
    let recentPool = [];

    for (let i = 0; i < totalCh; i++) {
      const chNouns = state.nouns.slice(i * cfg.nouns, (i + 1) * cfg.nouns);
      const chVerbs = state.verbs.slice(i * cfg.verbs, (i + 1) * cfg.verbs);
      const chAdjs = state.adjs.slice(i * cfg.adjs, (i + 1) * cfg.adjs);
      const words = [...chNouns, ...chVerbs, ...chAdjs];
      if (!words.length) continue;

      const chNum = i + 1;
      items.push({
        type: 'chapter',
        num: chNum,
        id: `${state.pace}_ch_${chNum}`,
        words,
        counts: { n: chNouns.length, v: chVerbs.length, a: chAdjs.length }
      });

      recentPool = recentPool.concat(words);
      if (chNum % 3 === 0) {
        items.push({
          type: 'checkpoint',
          num: chNum / 3,
          afterChapter: chNum,
          id: `${state.pace}_cp_${chNum / 3}`,
          words: recentPool.slice()
        });
        recentPool = [];
      }
    }
    return items;
  }

  function updateTopbar() {
    const romBtn = document.getElementById('romToggleBtn');
    romBtn.textContent = state.showRom ? 'ROM ON' : 'ROM OFF';
    romBtn.classList.toggle('active', state.showRom);
    document.getElementById('streakCount').textContent = state.streak;
    document.getElementById('xpCount').textContent = state.xp;
  }

  function render() {
    updateTopbar();
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === state.tab);
    });
    const main = document.getElementById('mainContent');
    if (state.tab === 'learn') renderLearn(main);
    else if (state.tab === 'review') renderReview(main);
    else if (state.tab === 'vault') renderVault(main);
    else renderProfile(main);
  }

  function renderLearn(container) {
    const items = buildChapters();
    const masteredCount = state.allWords.filter(w => getMastery(w).level >= 3).length;
    const learningCount = state.allWords.filter(w => {
      const l = getMastery(w).level;
      return l >= 1 && l < 3;
    }).length;
    const pct = state.allWords.length ? Math.round((masteredCount / state.allWords.length) * 100) : 0;

    const perPage = 12;
    const totalPages = Math.max(1, Math.ceil(items.length / perPage));
    if (state.chapterPage >= totalPages) state.chapterPage = totalPages - 1;
    const slice = items.slice(state.chapterPage * perPage, (state.chapterPage + 1) * perPage);
    const cfg = PACES[state.pace];

    container.innerHTML = `
      <div class="hero-card">
        <div class="hero-top">
          <div>
            <div class="hero-kicker">5:3:2 Korean Study Path</div>
            <h1 class="hero-title">${state.allWords.length.toLocaleString()} Everyday Words</h1>
            <p class="hero-sub">${masteredCount} mastered · ${learningCount} learning · ${cfg.nouns}N / ${cfg.verbs}V / ${cfg.adjs}A per chapter</p>
          </div>
          <div style="font-size:24px;font-weight:900;">${pct}%</div>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="pace-switcher">
          ${Object.values(PACES).map(p => `
            <button class="pace-btn ${state.pace === p.key ? 'active' : ''}" data-pace="${p.key}" type="button">
              ${p.label}<br><span style="font-size:10px;opacity:0.85;">${p.desc}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="chapter-pager">
        <button class="btn btn-outline btn-sm" id="prevPageBtn" type="button" ${state.chapterPage === 0 ? 'disabled style="opacity:0.45;"' : ''}>← Prev</button>
        <span style="font-size:13px;font-weight:800;color:var(--text-muted);">Section ${state.chapterPage + 1} / ${totalPages}</span>
        <button class="btn btn-outline btn-sm" id="nextPageBtn" type="button" ${state.chapterPage >= totalPages - 1 ? 'disabled style="opacity:0.45;"' : ''}>Next →</button>
      </div>

      <div class="chapter-list">
        ${slice.map(item => {
          if (item.type === 'checkpoint') {
            const done = !!state.completedLevels[item.id];
            return `
              <div class="chapter-card checkpoint">
                <div class="chapter-head">
                  <div>
                    <h2 class="chapter-title">Checkpoint Review ${item.num}</h2>
                    <div class="chapter-meta">Reviews Chapters ${item.afterChapter - 2}–${item.afterChapter} (${item.words.length} words)</div>
                  </div>
                  <span class="chapter-badge ${done ? 'done' : 'checkpoint-badge'}">${done ? 'Cleared ✓' : 'Review Gate'}</span>
                </div>
                <button class="btn btn-primary btn-block" data-start-checkpoint="${item.id}" type="button">
                  ${done ? 'Replay Checkpoint Review' : 'Start Checkpoint Review'}
                </button>
              </div>
            `;
          }

          const lvlDone = [1, 2, 3, 4].map(n => !!state.completedLevels[`${item.id}_l${n}`]);
          const doneCount = lvlDone.filter(Boolean).length;
          const preview = item.words.slice(0, 6);

          return `
            <div class="chapter-card">
              <div class="chapter-head">
                <div>
                  <h2 class="chapter-title">Chapter ${item.num}</h2>
                  <div class="chapter-meta">${item.counts.n} Nouns · ${item.counts.v} Verbs · ${item.counts.a} Adjectives</div>
                </div>
                <span class="chapter-badge ${doneCount === 4 ? 'done' : ''}">${doneCount}/4 Levels</span>
              </div>
              <div class="preview-chips">
                ${preview.map(w => `<span class="preview-chip">${escapeHtml(w.ko)}</span>`).join('')}
                ${item.words.length > 6 ? `<span class="preview-chip">+${item.words.length - 6} more</span>` : ''}
              </div>
              <div class="level-grid">
                <button class="level-btn ${lvlDone[0] ? 'done' : ''}" data-ch="${item.id}" data-lvl="1" type="button">
                  <div class="level-num">${lvlDone[0] ? '✓' : '1'}</div>
                  <div class="level-info"><div class="level-name">Study & Conjugate</div><div class="level-sub">Cards + rules</div></div>
                </button>
                <button class="level-btn ${lvlDone[1] ? 'done' : ''}" data-ch="${item.id}" data-lvl="2" type="button">
                  <div class="level-num">${lvlDone[1] ? '✓' : '2'}</div>
                  <div class="level-info"><div class="level-name">Listen & Choose</div><div class="level-sub">Audio + forms</div></div>
                </button>
                <button class="level-btn ${lvlDone[2] ? 'done' : ''}" data-ch="${item.id}" data-lvl="3" type="button">
                  <div class="level-num">${lvlDone[2] ? '✓' : '3'}</div>
                  <div class="level-info"><div class="level-name">Blanks & Build</div><div class="level-sub">SOV sentences</div></div>
                </button>
                <button class="level-btn ${lvlDone[3] ? 'done' : ''}" data-ch="${item.id}" data-lvl="4" type="button">
                  <div class="level-num">${lvlDone[3] ? '✓' : '4'}</div>
                  <div class="level-info"><div class="level-name">Speak & Boss</div><div class="level-sub">Voice + mastery</div></div>
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    container.querySelectorAll('[data-pace]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pace = btn.dataset.pace;
        state.chapterPage = 0;
        saveState();
        render();
        showToast(`Pace set to ${PACES[state.pace].label}`);
      });
    });

    const prevBtn = container.querySelector('#prevPageBtn');
    const nextBtn = container.querySelector('#nextPageBtn');
    if (prevBtn) prevBtn.addEventListener('click', () => { if (state.chapterPage > 0) { state.chapterPage--; render(); window.scrollTo(0, 0); } });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (state.chapterPage < totalPages - 1) { state.chapterPage++; render(); window.scrollTo(0, 0); } });

    const itemMap = new Map(items.map(x => [x.id, x]));
    container.querySelectorAll('[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ch = itemMap.get(btn.dataset.ch);
        if (ch) startChapterLevel(ch, Number(btn.dataset.lvl));
      });
    });

    container.querySelectorAll('[data-start-checkpoint]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cp = itemMap.get(btn.dataset.startCheckpoint);
        if (cp) startMixedDrill(`Checkpoint Review ${cp.num}`, cp.words, cp.id, 14, 'mixed');
      });
    });
  }

  function renderReview(container) {
    const learning = state.allWords.filter(w => {
      const l = getMastery(w).level;
      return l >= 1 && l < 3;
    });
    const mastered = state.allWords.filter(w => getMastery(w).level >= 3);
    const weak = state.allWords.filter(w => {
      const m = getMastery(w);
      return m.wrong > 0 && m.level < 3;
    });
    const activePool = [...weak, ...learning, ...mastered];
    const fallbackPool = activePool.length >= 8 ? activePool : state.allWords.slice(0, 30);
    const conjPool = fallbackPool.filter(w => w.pos !== 'noun');
    const conjFinal = conjPool.length >= 6 ? conjPool : [...state.verbs.slice(0, 15), ...state.adjs.slice(0, 10)];

    container.innerHTML = `
      <div class="section-header">
        <h1 class="section-title">Review Hub</h1>
      </div>

      <div class="stats-grid">
        <div class="stat-box"><div class="stat-num" style="color:var(--danger);">${weak.length}</div><div class="stat-lbl">Weak</div></div>
        <div class="stat-box"><div class="stat-num" style="color:var(--warning);">${learning.length}</div><div class="stat-lbl">Learning</div></div>
        <div class="stat-box"><div class="stat-num" style="color:var(--success);">${mastered.length}</div><div class="stat-lbl">Mastered</div></div>
      </div>

      <div class="drill-grid">
        <button class="drill-card" id="drillSmart" type="button">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="drill-icon">🧠</div>
            <div><div class="drill-title">Smart Spaced Review</div><div class="drill-desc">Prioritizes weak & learning words across all exercise types</div></div>
          </div>
          <span style="font-weight:800;color:var(--primary);">Start →</span>
        </button>

        <button class="drill-card" id="drillConj" type="button">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="drill-icon">⚡</div>
            <div><div class="drill-title">Conjugation Trainer</div><div class="drill-desc">Drill -아/어요 and -(스)ㅂ니다 / -(스)ㅂ니까? forms</div></div>
          </div>
          <span style="font-weight:800;color:var(--primary);">Start →</span>
        </button>

        <button class="drill-card" id="drillListen" type="button">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="drill-icon">🎧</div>
            <div><div class="drill-title">Listening Sprint</div><div class="drill-desc">Hear Korean audio and match the right meaning</div></div>
          </div>
          <span style="font-weight:800;color:var(--primary);">Start →</span>
        </button>

        <button class="drill-card" id="drillBuild" type="button">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="drill-icon">🧩</div>
            <div><div class="drill-title">Sentence Builder & Blanks</div><div class="drill-desc">Fill missing words and assemble Korean SOV sentences</div></div>
          </div>
          <span style="font-weight:800;color:var(--primary);">Start →</span>
        </button>

        <button class="drill-card" id="drillSpeak" type="button">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="drill-icon">🎙️</div>
            <div><div class="drill-title">Speaking Practice</div><div class="drill-desc">Pronounce words & sentences aloud with voice check</div></div>
          </div>
          <span style="font-weight:800;color:var(--primary);">Start →</span>
        </button>
      </div>
    `;

    container.querySelector('#drillSmart').addEventListener('click', () => startMixedDrill('Smart Review', fallbackPool, null, 12, 'mixed'));
    container.querySelector('#drillConj').addEventListener('click', () => startMixedDrill('Conjugation Trainer', conjFinal, null, 12, 'conjugate'));
    container.querySelector('#drillListen').addEventListener('click', () => startMixedDrill('Listening Sprint', fallbackPool, null, 10, 'listen'));
    container.querySelector('#drillBuild').addEventListener('click', () => startMixedDrill('Sentence Builder', fallbackPool, null, 10, 'sentence'));
    container.querySelector('#drillSpeak').addEventListener('click', () => startMixedDrill('Speaking Practice', fallbackPool, null, 8, 'speak'));
  }

  function renderVault(container) {
    const q = state.vaultSearch.trim().toLowerCase();
    const filtered = state.allWords.filter(w => {
      if (state.vaultFilter === 'noun' && w.pos !== 'noun') return false;
      if (state.vaultFilter === 'verb' && w.pos !== 'verb') return false;
      if (state.vaultFilter === 'adj' && w.pos !== 'adj') return false;
      if (state.vaultFilter === 'learning' && !(getMastery(w).level >= 1 && getMastery(w).level < 3)) return false;
      if (state.vaultFilter === 'mastered' && !(getMastery(w).level >= 3)) return false;
      if (!q) return true;
      return w.ko.includes(q) || w.en.toLowerCase().includes(q) || w.rom.toLowerCase().includes(q);
    });

    const visible = filtered.slice(0, state.vaultLimit);

    container.innerHTML = `
      <div class="section-header">
        <h1 class="section-title">Word Vault (${state.allWords.length})</h1>
        <button class="btn btn-primary btn-sm" id="openImportBtn" type="button">+ Import Words</button>
      </div>

      <input id="vaultSearchInput" class="search-input" type="search" placeholder="Search Hangul, English, or romanization..." value="${escapeHtml(state.vaultSearch)}" />

      <div class="filter-row">
        <button class="filter-pill ${state.vaultFilter === 'all' ? 'active' : ''}" data-filter="all" type="button">All (${state.allWords.length})</button>
        <button class="filter-pill ${state.vaultFilter === 'noun' ? 'active' : ''}" data-filter="noun" type="button">Nouns (${state.nouns.length})</button>
        <button class="filter-pill ${state.vaultFilter === 'verb' ? 'active' : ''}" data-filter="verb" type="button">Verbs (${state.verbs.length})</button>
        <button class="filter-pill ${state.vaultFilter === 'adj' ? 'active' : ''}" data-filter="adj" type="button">Adjectives (${state.adjs.length})</button>
        <button class="filter-pill ${state.vaultFilter === 'learning' ? 'active' : ''}" data-filter="learning" type="button">Learning</button>
        <button class="filter-pill ${state.vaultFilter === 'mastered' ? 'active' : ''}" data-filter="mastered" type="button">Mastered</button>
      </div>

      <div class="vault-list" id="vaultList">
        ${visible.length === 0 ? `<div class="card" style="text-align:center;color:var(--text-muted);padding:32px;">No matching words found.</div>` : visible.map(w => {
          const st = getMasteryLabel(w);
          return `
            <div class="word-row" data-word-id="${escapeHtml(w.id)}">
              <div class="word-row-main">
                <div class="word-row-top">
                  <span class="word-ko">${escapeHtml(w.ko)}</span>
                  ${state.showRom ? `<span class="word-rom">${escapeHtml(w.rom)}</span>` : ''}
                </div>
                <div class="word-en">${escapeHtml(w.en)}</div>
              </div>
              <div class="word-row-right">
                <span class="status-pill ${st.cls}">${st.text}</span>
                <button class="audio-btn" data-speak="${escapeHtml(w.ko)}" type="button" aria-label="Listen">🔊</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      ${filtered.length > state.vaultLimit ? `
        <button class="btn btn-outline btn-block" id="loadMoreBtn" style="margin-top:12px;" type="button">
          Load More (${filtered.length - state.vaultLimit} remaining)
        </button>
      ` : ''}
    `;

    const searchEl = container.querySelector('#vaultSearchInput');
    searchEl.addEventListener('input', e => {
      state.vaultSearch = e.target.value;
      state.vaultLimit = 60;
      const pos = e.target.selectionStart;
      render();
      const again = document.getElementById('vaultSearchInput');
      if (again) {
        again.focus();
        again.setSelectionRange(pos, pos);
      }
    });

    container.querySelectorAll('[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.vaultFilter = btn.dataset.filter;
        state.vaultLimit = 60;
        render();
      });
    });

    container.querySelector('#openImportBtn').addEventListener('click', openImportModal);

    container.querySelectorAll('[data-speak]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        speakKo(btn.dataset.speak, false);
      });
    });

    container.querySelectorAll('[data-word-id]').forEach(row => {
      row.addEventListener('click', () => {
        const w = state.wordMap.get(row.dataset.wordId);
        if (w) openWordDetailModal(w);
      });
    });

    const loadMoreBtn = container.querySelector('#loadMoreBtn');
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => {
        state.vaultLimit += 80;
        render();
      });
    }
  }

  function renderProfile(container) {
    const nMastered = state.nouns.filter(w => getMastery(w).level >= 3).length;
    const vMastered = state.verbs.filter(w => getMastery(w).level >= 3).length;
    const aMastered = state.adjs.filter(w => getMastery(w).level >= 3).length;
    const nPct = state.nouns.length ? Math.round((nMastered / state.nouns.length) * 100) : 0;
    const vPct = state.verbs.length ? Math.round((vMastered / state.verbs.length) * 100) : 0;
    const aPct = state.adjs.length ? Math.round((aMastered / state.adjs.length) * 100) : 0;

    container.innerHTML = `
      <div class="section-header">
        <h1 class="section-title">Profile & Settings</h1>
      </div>

      <div class="stats-grid">
        <div class="stat-box"><div class="stat-num">🔥 ${state.streak}</div><div class="stat-lbl">Day Streak</div></div>
        <div class="stat-box"><div class="stat-num">⚡ ${state.xp}</div><div class="stat-lbl">Total XP</div></div>
        <div class="stat-box"><div class="stat-num">${nMastered + vMastered + aMastered}</div><div class="stat-lbl">Mastered</div></div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="font-size:15px;font-weight:800;margin-bottom:12px;">Mastery Breakdown</div>
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;"><span>Nouns</span><span>${nMastered} / ${state.nouns.length}</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${nPct}%"></div></div>
        </div>
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;"><span>Verbs</span><span>${vMastered} / ${state.verbs.length}</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${vPct}%;background:var(--success);"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;"><span>Adjectives</span><span>${aMastered} / ${state.adjs.length}</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${aPct}%;background:var(--purple);"></div></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="font-size:15px;font-weight:800;margin-bottom:10px;">Korean Speech Speed</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
          <button class="btn ${state.speechRate === 0.78 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="0.78" type="button">Slow</button>
          <button class="btn ${state.speechRate === 0.92 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="0.92" type="button">Natural</button>
          <button class="btn ${state.speechRate === 1.05 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="1.05" type="button">Fast</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="font-size:15px;font-weight:800;margin-bottom:6px;">Vocabulary Source</div>
        <p style="margin:0 0 12px;font-size:13px;color:var(--text-muted);line-height:1.45;">
          Loaded from <strong>vocab/nouns.json</strong> (${state.nouns.length}), <strong>vocab/verbs.json</strong> (${state.verbs.length}), and <strong>vocab/adjectives.json</strong> (${state.adjs.length}).
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-soft btn-sm" id="exportBackupBtn" type="button">Copy Progress Backup</button>
          <button class="btn btn-danger btn-sm" id="resetProgressBtn" type="button">Reset Progress</button>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-rate]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.speechRate = Number(btn.dataset.rate);
        saveState();
        render();
        speakKo('안녕하세요', false);
      });
    });

    container.querySelector('#exportBackupBtn').addEventListener('click', async () => {
      const data = localStorage.getItem(STORAGE_KEY) || '{}';
      try {
        await navigator.clipboard.writeText(data);
        showToast('Progress backup copied to clipboard');
      } catch (e) {
        showToast('Backup saved in browser storage');
      }
    });

    container.querySelector('#resetProgressBtn').addEventListener('click', () => {
      if (confirm('Reset all XP, streaks, and word mastery?')) {
        state.xp = 0;
        state.streak = 1;
        state.mastery = {};
        state.completedLevels = {};
        saveState();
        render();
        showToast('Progress reset');
      }
    });
  }

  function renderConjugationBlock(word) {
    if (!word.conj) return '';
    return `
      <div class="info-box">
        <div class="info-label">Conjugations (-아/어요 & -(스)ㅂ니다/까?)</div>
        <div class="conj-grid">
          <div class="conj-row">
            <div>
              <div class="conj-tag">Polite Informal (-아/어요)</div>
              <div class="conj-val">${escapeHtml(word.conj.yo)}</div>
              ${state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(word.conj.yo))}</div>` : ''}
              <div class="conj-sub">${escapeHtml(word.conj.yoRule)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(word.conj.yo)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Formal Polite (-(스)ㅂ니다)</div>
              <div class="conj-val">${escapeHtml(word.conj.nida)}</div>
              ${state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(word.conj.nida))}</div>` : ''}
              <div class="conj-sub">${escapeHtml(word.conj.nidaRule)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(word.conj.nida)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Formal Question (-(스)ㅂ니까?)</div>
              <div class="conj-val">${escapeHtml(word.conj.nikka)}</div>
              ${state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(word.conj.nikka))}</div>` : ''}
            </div>
            <button class="audio-btn" data-say="${escapeHtml(word.conj.nikka)}" type="button">🔊</button>
          </div>
        </div>
      </div>
    `;
  }

  function openWordDetailModal(word) {
    const modal = document.getElementById('modalOverlay');
    const posCls = word.pos === 'noun' ? 'pos-noun' : word.pos === 'verb' ? 'pos-verb' : 'pos-adj';
    const posLabel = word.pos === 'noun' ? 'Noun' : word.pos === 'verb' ? 'Verb' : 'Adjective';
    const st = getMasteryLabel(word);

    modal.innerHTML = `
      <div class="modal-sheet">
        <div class="modal-head">
          <span class="pos-tag ${posCls}">${posLabel}</span>
          <button class="close-btn" id="closeModalBtn" type="button">✕</button>
        </div>

        <div class="flash-ko">${escapeHtml(word.ko)}</div>
        ${state.showRom ? `<div class="flash-rom">${escapeHtml(word.rom)}</div>` : ''}
        <div class="flash-en">${escapeHtml(word.en)}</div>

        <div class="audio-bar">
          <button class="btn btn-soft btn-sm" data-say="${escapeHtml(word.ko)}" type="button">🔊 Normal</button>
          <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(word.ko)}" type="button">🐢 Slow</button>
          <button class="btn btn-outline btn-sm" id="toggleMasteryBtn" type="button">${st.text}</button>
        </div>

        <div class="info-box">
          <div class="info-label">How to Use</div>
          <div class="info-text">${escapeHtml(word.usage)}</div>
        </div>

        <div class="info-box">
          <div class="info-label">Example Sentence</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div>
              <div style="font-size:17px;font-weight:800;">${escapeHtml(word.ex)}</div>
              ${state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(word.ex))}</div>` : ''}
              <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">${escapeHtml(word.exEn)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(word.ex)}" type="button">🔊</button>
          </div>
        </div>

        ${renderConjugationBlock(word)}
      </div>
    `;

    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');

    const close = () => {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    };
    modal.querySelector('#closeModalBtn').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    modal.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => speakKo(b.dataset.say, false)));
    modal.querySelectorAll('[data-say-slow]').forEach(b => b.addEventListener('click', () => speakKo(b.dataset.saySlow, true)));
    modal.querySelector('#toggleMasteryBtn').addEventListener('click', () => {
      const m = getMastery(word);
      m.level = m.level >= 3 ? 0 : 3;
      state.mastery[word.ko] = m;
      saveState();
      openWordDetailModal(word);
      render();
    });
  }

  function openImportModal() {
    const modal = document.getElementById('modalOverlay');
    modal.innerHTML = `
      <div class="modal-sheet">
        <div class="modal-head">
          <h2 class="modal-title">Import Extra Words</h2>
          <button class="close-btn" id="closeModalBtn" type="button">✕</button>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:var(--text-muted);line-height:1.45;">
          Paste one word per line using <strong>Hangul | English | type</strong> (noun, verb, or adj).
        </p>
        <div style="font-size:12px;background:var(--surface-soft);padding:10px;border-radius:10px;font-family:monospace;">
          고양이 | cat | noun<br>
          수영하다 | to swim | verb<br>
          행복하다 | to be happy | adj
        </div>
        <textarea id="importArea" class="textarea-box" placeholder="Hangul | English | noun/verb/adj"></textarea>
        <button class="btn btn-primary btn-block" id="runImportBtn" type="button">Add to Word Vault</button>
      </div>
    `;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');

    const close = () => {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    };
    modal.querySelector('#closeModalBtn').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    modal.querySelector('#runImportBtn').addEventListener('click', () => {
      const lines = (modal.querySelector('#importArea').value || '').split(/\r?\n/);
      let added = 0;
      lines.forEach(line => {
        const parts = line.split('|').map(s => s.trim()).filter(Boolean);
        if (parts.length < 2) return;
        const ko = parts[0];
        const en = parts[1];
        let pos = (parts[2] || '').toLowerCase();
        if (pos.startsWith('v')) pos = 'verb';
        else if (pos.startsWith('a')) pos = 'adj';
        else if (pos.startsWith('n')) pos = 'noun';
        else pos = ko.endsWith('다') ? 'verb' : 'noun';
        if (!state.wordMap.has(`${pos}_${ko}`)) {
          state.customWords.push({ ko, en, pos });
          added++;
        }
      });
      if (added > 0) {
        saveState();
        rebuildWordLists(cachedBaseData.nouns, cachedBaseData.verbs, cachedBaseData.adjs);
        render();
        showToast(`Added ${added} word${added > 1 ? 's' : ''}!`);
        close();
      } else {
        showToast('No new valid lines found');
      }
    });
  }

  function makeDistractors(target, pool, keyFn, count = 3) {
    const targetVal = keyFn(target);
    const samePos = pool.filter(w => w.pos === target.pos && keyFn(w) !== targetVal);
    const fallback = state.allWords.filter(w => w.pos === target.pos && keyFn(w) !== targetVal);
    const source = shuffle(samePos.length >= count ? samePos : fallback);
    const picked = [];
    const seen = new Set([targetVal]);
    for (const item of source) {
      const val = keyFn(item);
      if (!seen.has(val)) {
        seen.add(val);
        picked.push(val);
        if (picked.length === count) break;
      }
    }
    return shuffle([targetVal, ...picked]);
  }

  function makeConjugationQuestion(word) {
    const askFormal = Math.random() < 0.45;
    const askQuestionForm = askFormal && Math.random() < 0.5;
    const targetForm = askFormal ? (askQuestionForm ? word.conj.nikka : word.conj.nida) : word.conj.yo;
    const label = askFormal
      ? (askQuestionForm ? 'Formal Question (-(스)ㅂ니까?)' : 'Formal Polite (-(스)ㅂ니다)')
      : 'Polite Informal (-아/어요)';

    const stem = word.ko.slice(0, -1);
    const wrongs = new Set();
    if (!askFormal) {
      wrongs.add(stem + '아요');
      wrongs.add(stem + '어요');
      wrongs.add(stem + '해요');
      wrongs.add(stem + '워요');
    } else if (askQuestionForm) {
      wrongs.add(stem + '습니까?');
      wrongs.add(stem + 'ㅂ니까?');
      wrongs.add(word.conj.yo.replace(/요$/, '니까?'));
    } else {
      wrongs.add(stem + '습니다');
      wrongs.add(stem + '니다');
      wrongs.add(word.conj.yo.replace(/요$/, '니다'));
    }
    wrongs.delete(targetForm);
    const extraPool = shuffle(state.allWords.filter(w => w.conj && w.ko !== word.ko));
    for (const e of extraPool) {
      if (wrongs.size >= 3) break;
      const cand = askFormal ? (askQuestionForm ? e.conj.nikka : e.conj.nida) : e.conj.yo;
      if (cand !== targetForm) wrongs.add(cand);
    }

    return {
      kind: 'mcq',
      badge: 'Conjugation Drill',
      word,
      promptBig: word.ko,
      promptSub: `${word.en} → Choose ${label}`,
      answer: targetForm,
      options: shuffle([targetForm, ...Array.from(wrongs).slice(0, 3)]),
      explain: askFormal ? word.conj.nidaRule : word.conj.yoRule,
      speakAfter: targetForm
    };
  }

  function makeFillBlankQuestion(word, pool) {
    const targetToken = word.conj ? word.conj.yo : word.ko;
    const sentence = word.ex || '';
    let blanked = sentence;
    if (sentence.includes(targetToken)) {
      blanked = sentence.replace(targetToken, '_____');
    } else if (sentence.includes(word.ko)) {
      blanked = sentence.replace(word.ko, '_____');
    } else {
      return {
        kind: 'mcq',
        badge: 'Choose Korean',
        word,
        promptBig: word.en,
        promptSub: 'Pick the matching Korean word',
        answer: word.ko,
        options: makeDistractors(word, pool, w => w.ko, 3),
        explain: `${word.ko} (${word.rom}) = ${word.en}`,
        speakAfter: word.ko
      };
    }

    const answer = sentence.includes(targetToken) ? targetToken : word.ko;
    const options = makeDistractors(word, pool, w => (answer === targetToken && w.conj ? w.conj.yo : w.ko), 3);
    if (!options.includes(answer)) options[0] = answer;

    return {
      kind: 'mcq',
      badge: 'Fill in the Blank',
      word,
      promptBig: blanked,
      promptSub: word.exEn,
      answer,
      options: shuffle(options),
      explain: `${word.ex} — ${word.exEn}`,
      speakAfter: word.ex
    };
  }

  function makeSentenceBuilderQuestion(word) {
    const clean = (word.ex || '').replace(/[.?!]+$/, '').trim();
    const tokens = clean.split(/\s+/).filter(Boolean);
    if (tokens.length < 3 || tokens.length > 7) return null;
    return {
      kind: 'builder',
      badge: 'Sentence Builder',
      word,
      promptSub: word.exEn,
      targetTokens: tokens,
      bankTokens: shuffle(tokens.map((t, i) => ({ id: i, text: t }))),
      placed: [],
      fullSentence: word.ex
    };
  }

  function makeSpeakQuestion(word) {
    const useSentence = Math.random() < 0.35 && word.ex && word.ex.length <= 22;
    const phrase = useSentence ? word.ex : (word.conj ? word.conj.yo : word.ko);
    const meaning = useSentence ? word.exEn : `${word.en}${word.conj ? ` (${word.ko})` : ''}`;
    return {
      kind: 'speak',
      badge: 'Speak Korean',
      word,
      phrase,
      rom: romanizeKo(phrase),
      meaning,
      transcript: ''
    };
  }

  function startChapterLevel(chapter, levelNum) {
    const words = chapter.words;
    const completeKey = `${chapter.id}_l${levelNum}`;

    if (levelNum === 1) {
      openSession({
        title: `Ch ${chapter.num} · Level 1: Study & Conjugate`,
        completeKey,
        mode: 'study',
        steps: words.map(w => ({ kind: 'study', word: w })),
        index: 0,
        correctCount: 0,
        answered: false
      });
      return;
    }

    const steps = [];
    if (levelNum === 2) {
      shuffle(words).forEach((w, idx) => {
        if (w.conj && idx % 3 === 0) {
          steps.push(makeConjugationQuestion(w));
        } else if (idx % 2 === 0) {
          steps.push({
            kind: 'listen',
            badge: 'Listen & Choose',
            word: w,
            audioText: w.ko,
            answer: w.en,
            options: makeDistractors(w, words, x => x.en, 3),
            explain: `${w.ko} (${w.rom}) = ${w.en}`,
            speakAfter: w.ko
          });
        } else {
          steps.push({
            kind: 'mcq',
            badge: 'Choose Word',
            word: w,
            promptBig: w.en,
            promptSub: 'Select the matching Korean word',
            answer: w.ko,
            options: makeDistractors(w, words, x => x.ko, 3),
            explain: `${w.ko} (${w.rom}) = ${w.en}`,
            speakAfter: w.ko
          });
        }
      });
      openSession({
        title: `Ch ${chapter.num} · Level 2: Listen & Choose`,
        completeKey,
        mode: 'quiz',
        steps: steps.slice(0, 12),
        index: 0,
        correctCount: 0,
        answered: false
      });
      return;
    }

    if (levelNum === 3) {
      shuffle(words).forEach((w, idx) => {
        if (idx % 2 === 0) steps.push(makeFillBlankQuestion(w, words));
        else steps.push(makeSentenceBuilderQuestion(w) || makeFillBlankQuestion(w, words));
      });
      openSession({
        title: `Ch ${chapter.num} · Level 3: Blanks & Build`,
        completeKey,
        mode: 'quiz',
        steps: steps.slice(0, 10),
        index: 0,
        correctCount: 0,
        answered: false
      });
      return;
    }

    const sample = shuffle(words);
    sample.slice(0, 4).forEach(w => steps.push(makeSpeakQuestion(w)));
    sample.slice(4, 10).forEach((w, idx) => {
      if (w.conj && idx % 2 === 0) steps.push(makeConjugationQuestion(w));
      else steps.push(makeFillBlankQuestion(w, words));
    });
    openSession({
      title: `Ch ${chapter.num} · Level 4: Speak & Boss`,
      completeKey,
      mode: 'boss',
      steps: shuffle(steps).slice(0, 10),
      index: 0,
      correctCount: 0,
      answered: false
    });
  }

  function startMixedDrill(title, pool, completeKey, count, kind) {
    const picked = shuffle(pool).slice(0, Math.min(count, pool.length));
    const steps = [];
    picked.forEach((w, idx) => {
      if (kind === 'conjugate' && w.conj) {
        steps.push(makeConjugationQuestion(w));
      } else if (kind === 'listen') {
        steps.push({
          kind: 'listen',
          badge: 'Listening Sprint',
          word: w,
          audioText: w.ko,
          answer: w.en,
          options: makeDistractors(w, pool, x => x.en, 3),
          explain: `${w.ko} (${w.rom}) = ${w.en}`,
          speakAfter: w.ko
        });
      } else if (kind === 'sentence') {
        const b = idx % 2 === 0 ? makeSentenceBuilderQuestion(w) : null;
        steps.push(b || makeFillBlankQuestion(w, pool));
      } else if (kind === 'speak') {
        steps.push(makeSpeakQuestion(w));
      } else {
        const r = idx % 5;
        if (r === 0 && w.conj) steps.push(makeConjugationQuestion(w));
        else if (r === 1) {
          steps.push({
            kind: 'listen',
            badge: 'Listen & Choose',
            word: w,
            audioText: w.ko,
            answer: w.en,
            options: makeDistractors(w, pool, x => x.en, 3),
            explain: `${w.ko} (${w.rom}) = ${w.en}`,
            speakAfter: w.ko
          });
        } else if (r === 2) steps.push(makeFillBlankQuestion(w, pool));
        else if (r === 3) steps.push(makeSentenceBuilderQuestion(w) || makeFillBlankQuestion(w, pool));
        else steps.push(makeSpeakQuestion(w));
      }
    });

    openSession({
      title,
      completeKey,
      mode: 'quiz',
      steps,
      index: 0,
      correctCount: 0,
      answered: false
    });
  }

  function openSession(sessionObj) {
    state.session = sessionObj;
    const overlay = document.getElementById('sessionOverlay');
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
    renderSession();
  }

  function closeSession() {
    if (state.recognition) {
      try { state.recognition.abort(); } catch (e) {}
      state.recognition = null;
    }
    state.session = null;
    const overlay = document.getElementById('sessionOverlay');
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    render();
  }

  function advanceSession() {
    const s = state.session;
    if (!s) return;
    if (s.index + 1 >= s.steps.length) {
      if (s.completeKey) state.completedLevels[s.completeKey] = true;
      if (s.mode === 'boss') {
        s.steps.forEach(st => {
          if (st.word) {
            const m = getMastery(st.word);
            m.level = Math.max(m.level, 3);
            state.mastery[st.word.ko] = m;
          }
        });
      }
      state.xp += 30;
      touchStreak();
      saveState();
      renderSessionComplete();
      return;
    }
    s.index += 1;
    s.answered = false;
    s.lastOk = null;
    s.lastFeedback = '';
    renderSession();
  }

  function renderSessionComplete() {
    const s = state.session;
    const overlay = document.getElementById('sessionOverlay');
    const total = s.steps.length;
    const scoreText = s.mode === 'study' ? `Studied all ${total} words!` : `Score: ${s.correctCount} / ${total}`;

    overlay.innerHTML = `
      <div class="session-header">
        <button class="close-btn" id="closeSessionBtn" type="button">✕</button>
        <div class="session-progress"><div class="progress-track"><div class="progress-fill" style="width:100%;"></div></div></div>
        <div class="session-count">Done</div>
      </div>
      <div class="session-body" style="justify-content:center;text-align:center;">
        <div class="flashcard">
          <div style="font-size:48px;margin-bottom:8px;">🎉</div>
          <h2 style="margin:0 0 8px;font-size:24px;font-weight:900;">Level Complete!</h2>
          <p style="margin:0 0 12px;color:var(--text-muted);font-size:15px;">${escapeHtml(s.title)}</p>
          <div style="font-size:18px;font-weight:800;color:var(--primary);margin-bottom:16px;">${scoreText} · +30 Bonus XP</div>
          <button class="btn btn-primary btn-block" id="finishSessionBtn" type="button">Continue</button>
        </div>
      </div>
    `;

    overlay.querySelector('#closeSessionBtn').addEventListener('click', closeSession);
    overlay.querySelector('#finishSessionBtn').addEventListener('click', closeSession);
  }

  function renderSession() {
    const s = state.session;
    if (!s) return;
    const step = s.steps[s.index];
    const pct = Math.round((s.index / s.steps.length) * 100);
    const overlay = document.getElementById('sessionOverlay');

    let bodyHtml = '';
    if (step.kind === 'study') {
      const w = step.word;
      const posCls = w.pos === 'noun' ? 'pos-noun' : w.pos === 'verb' ? 'pos-verb' : 'pos-adj';
      const posLabel = w.pos === 'noun' ? 'Noun' : w.pos === 'verb' ? 'Verb' : 'Adjective';
      bodyHtml = `
        <div class="flashcard">
          <span class="pos-tag ${posCls}">${posLabel}</span>
          <div class="flash-ko">${escapeHtml(w.ko)}</div>
          ${state.showRom ? `<div class="flash-rom">${escapeHtml(w.rom)}</div>` : ''}
          <div class="flash-en">${escapeHtml(w.en)}</div>
          <div class="audio-bar">
            <button class="btn btn-soft btn-sm" data-say="${escapeHtml(w.ko)}" type="button">🔊 Listen</button>
            <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(w.ko)}" type="button">🐢 Slow</button>
          </div>
          <div class="info-box">
            <div class="info-label">How to Use</div>
            <div class="info-text">${escapeHtml(w.usage)}</div>
          </div>
          <div class="info-box">
            <div class="info-label">Example Sentence</div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div>
                <div style="font-size:16px;font-weight:800;">${escapeHtml(w.ex)}</div>
                ${state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(w.ex))}</div>` : ''}
                <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">${escapeHtml(w.exEn)}</div>
              </div>
              <button class="audio-btn" data-say="${escapeHtml(w.ex)}" type="button">🔊</button>
            </div>
          </div>
          ${renderConjugationBlock(w)}
        </div>
        <button class="btn btn-primary btn-block" id="studyNextBtn" type="button">
          ${s.index + 1 >= s.steps.length ? 'Finish Study Deck ✓' : 'Got It → Next Word'}
        </button>
      `;
    } else if (step.kind === 'listen') {
      bodyHtml = `
        <div class="quiz-prompt-card">
          <span class="quiz-type">${escapeHtml(step.badge)}</span>
          <p class="quiz-sub" style="margin:0 0 12px;">Tap to listen and select the correct English meaning</p>
          <div style="display:flex;justify-content:center;gap:10px;">
            <button class="btn btn-primary" data-say="${escapeHtml(step.audioText)}" type="button">🔊 Play Audio</button>
            <button class="btn btn-outline" data-say-slow="${escapeHtml(step.audioText)}" type="button">🐢 Slow</button>
          </div>
          ${s.answered ? `<div style="margin-top:12px;font-size:22px;font-weight:900;">${escapeHtml(step.word.ko)}</div>` : ''}
        </div>
        <div class="options-grid">
          ${step.options.map(opt => {
            let cls = 'option-btn';
            if (s.answered) {
              if (opt === step.answer) cls += ' correct';
              else if (opt === s.selectedOption) cls += ' wrong';
            }
            return `<button class="${cls}" data-opt="${escapeHtml(opt)}" type="button" ${s.answered ? 'disabled' : ''}><span>${escapeHtml(opt)}</span></button>`;
          }).join('')}
        </div>
        ${s.answered ? `
          <div class="feedback-banner ${s.lastOk ? 'ok' : 'bad'}">${escapeHtml(s.lastFeedback)}</div>
          <button class="btn btn-primary btn-block" id="nextStepBtn" type="button">Continue →</button>
        ` : ''}
      `;
    } else if (step.kind === 'mcq') {
      bodyHtml = `
        <div class="quiz-prompt-card">
          <span class="quiz-type">${escapeHtml(step.badge)}</span>
          <div class="quiz-big">${escapeHtml(step.promptBig)}</div>
          <div class="quiz-sub">${escapeHtml(step.promptSub)}</div>
        </div>
        <div class="options-grid">
          ${step.options.map(opt => {
            let cls = 'option-btn';
            if (s.answered) {
              if (opt === step.answer) cls += ' correct';
              else if (opt === s.selectedOption) cls += ' wrong';
            }
            return `<button class="${cls}" data-opt="${escapeHtml(opt)}" type="button" ${s.answered ? 'disabled' : ''}><span>${escapeHtml(opt)}</span></button>`;
          }).join('')}
        </div>
        ${s.answered ? `
          <div class="feedback-banner ${s.lastOk ? 'ok' : 'bad'}">${escapeHtml(s.lastFeedback)}</div>
          <button class="btn btn-primary btn-block" id="nextStepBtn" type="button">Continue →</button>
        ` : ''}
      `;
    } else if (step.kind === 'builder') {
      const placedIds = new Set(step.placed.map(p => p.id));
      bodyHtml = `
        <div class="quiz-prompt-card">
          <span class="quiz-type">${escapeHtml(step.badge)}</span>
          <div class="quiz-big" style="font-size:21px;">${escapeHtml(step.promptSub)}</div>
          <div class="quiz-sub">Tap the Korean tiles in order to build the sentence</div>
        </div>
        <div class="sentence-slots" id="sentenceSlots">
          ${step.placed.length === 0 ? `<span style="color:var(--text-muted);font-size:13px;">Tap words below...</span>` : step.placed.map((p, i) => `
            <button class="tile-btn placed" data-remove-idx="${i}" type="button" ${s.answered ? 'disabled' : ''}>${escapeHtml(p.text)}</button>
          `).join('')}
        </div>
        <div class="word-bank">
          ${step.bankTokens.map(tok => `
            <button class="tile-btn ${placedIds.has(tok.id) ? 'used' : ''}" data-add-id="${tok.id}" type="button" ${s.answered ? 'disabled' : ''}>${escapeHtml(tok.text)}</button>
          `).join('')}
        </div>
        ${!s.answered ? `
          <button class="btn btn-primary btn-block" id="checkBuilderBtn" type="button" ${step.placed.length !== step.targetTokens.length ? 'disabled style="opacity:0.45;"' : ''}>Check Sentence</button>
        ` : `
          <div class="feedback-banner ${s.lastOk ? 'ok' : 'bad'}">${escapeHtml(s.lastFeedback)}</div>
          <button class="btn btn-primary btn-block" id="nextStepBtn" type="button">Continue →</button>
        `}
      `;
    } else if (step.kind === 'speak') {
      const hasSpeech = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      bodyHtml = `
        <div class="quiz-prompt-card">
          <span class="quiz-type">${escapeHtml(step.badge)}</span>
          <div class="quiz-big">${escapeHtml(step.phrase)}</div>
          ${state.showRom ? `<div class="flash-rom">${escapeHtml(step.rom)}</div>` : ''}
          <div class="quiz-sub">${escapeHtml(step.meaning)}</div>
          <div style="margin-top:12px;display:flex;justify-content:center;gap:8px;">
            <button class="btn btn-soft btn-sm" data-say="${escapeHtml(step.phrase)}" type="button">🔊 Hear Model</button>
            <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(step.phrase)}" type="button">🐢 Slow</button>
          </div>
          <button class="mic-btn ${s.listening ? 'listening' : ''}" id="micBtn" type="button" aria-label="Speak">🎙️</button>
          <div style="font-size:13px;color:var(--text-muted);font-weight:600;">
            ${s.listening ? 'Listening in Korean...' : (step.transcript ? `Heard: "${escapeHtml(step.transcript)}"` : (hasSpeech ? 'Tap the mic and say the phrase aloud' : 'Tap below after speaking aloud'))}
          </div>
        </div>
        ${!s.answered ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button class="btn btn-success" id="selfPassBtn" type="button">I Said It ✓</button>
            <button class="btn btn-outline" id="selfSkipBtn" type="button">Practice Later</button>
          </div>
        ` : `
          <div class="feedback-banner ${s.lastOk ? 'ok' : 'bad'}">${escapeHtml(s.lastFeedback)}</div>
          <button class="btn btn-primary btn-block" id="nextStepBtn" type="button">Continue →</button>
        `}
      `;
    }

    overlay.innerHTML = `
      <div class="session-header">
        <button class="close-btn" id="closeSessionBtn" type="button">✕</button>
        <div class="session-progress">
          <div style="font-size:12px;font-weight:800;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(s.title)}</div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
        <div class="session-count">${s.index + 1}/${s.steps.length}</div>
      </div>
      <div class="session-body">${bodyHtml}</div>
    `;

    overlay.querySelector('#closeSessionBtn').addEventListener('click', closeSession);
    overlay.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => speakKo(b.dataset.say, false)));
    overlay.querySelectorAll('[data-say-slow]').forEach(b => b.addEventListener('click', () => speakKo(b.dataset.saySlow, true)));

    if (step.kind === 'study') {
      overlay.querySelector('#studyNextBtn').addEventListener('click', () => {
        recordWordResult(step.word, true, 1);
        s.correctCount += 1;
        advanceSession();
      });
    }

    if (step.kind === 'listen' || step.kind === 'mcq') {
      if (step.kind === 'listen' && !s.answered && !step._autoPlayed) {
        step._autoPlayed = true;
        setTimeout(() => speakKo(step.audioText, false), 180);
      }
      overlay.querySelectorAll('[data-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (s.answered) return;
          s.answered = true;
          s.selectedOption = btn.dataset.opt;
          const ok = btn.dataset.opt === step.answer;
          s.lastOk = ok;
          if (ok) s.correctCount += 1;
          s.lastFeedback = ok ? `Correct! ${step.explain}` : `Answer: ${step.answer} — ${step.explain}`;
          recordWordResult(step.word, ok, ok ? 2 : 1);
          if (step.speakAfter) speakKo(step.speakAfter, false);
          renderSession();
        });
      });
    }

    if (step.kind === 'builder') {
      overlay.querySelectorAll('[data-add-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.addId);
          const tok = step.bankTokens.find(t => t.id === id);
          if (tok) {
            step.placed.push(tok);
            renderSession();
          }
        });
      });
      overlay.querySelectorAll('[data-remove-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.removeIdx);
          step.placed.splice(idx, 1);
          renderSession();
        });
      });
      const checkBtn = overlay.querySelector('#checkBuilderBtn');
      if (checkBtn) {
        checkBtn.addEventListener('click', () => {
          const built = step.placed.map(p => p.text).join(' ');
          const target = step.targetTokens.join(' ');
          const ok = built === target;
          s.answered = true;
          s.lastOk = ok;
          if (ok) s.correctCount += 1;
          s.lastFeedback = ok ? `Great sentence! ${step.fullSentence}` : `Correct order: ${step.fullSentence}`;
          recordWordResult(step.word, ok, ok ? 2 : 1);
          speakKo(step.fullSentence, false);
          renderSession();
        });
      }
    }

    if (step.kind === 'speak') {
      const micBtn = overlay.querySelector('#micBtn');
      if (micBtn) micBtn.addEventListener('click', () => startVoiceRecognition(step));
      const passBtn = overlay.querySelector('#selfPassBtn');
      if (passBtn) {
        passBtn.addEventListener('click', () => {
          s.answered = true;
          s.lastOk = true;
          s.correctCount += 1;
          s.lastFeedback = `Nice work speaking "${step.phrase}"!`;
          recordWordResult(step.word, true, 2);
          renderSession();
        });
      }
      const skipBtn = overlay.querySelector('#selfSkipBtn');
      if (skipBtn) {
        skipBtn.addEventListener('click', () => {
          s.answered = true;
          s.lastOk = false;
          s.lastFeedback = `Listen again and keep practicing "${step.phrase}".`;
          recordWordResult(step.word, false, 1);
          renderSession();
        });
      }
    }

    const nextBtn = overlay.querySelector('#nextStepBtn');
    if (nextBtn) nextBtn.addEventListener('click', advanceSession);
  }

  function normalizeKo(s) {
    return String(s || '').replace(/[^가-힣]/g, '');
  }

  function startVoiceRecognition(step) {
    const s = state.session;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast('Mic recognition unavailable here — use "I Said It ✓"');
      speakKo(step.phrase, false);
      return;
    }
    try {
      if (state.recognition) state.recognition.abort();
      const rec = new SR();
      rec.lang = 'ko-KR';
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      state.recognition = rec;
      s.listening = true;
      renderSession();

      rec.onresult = e => {
        s.listening = false;
        const alts = Array.from(e.results[0]).map(r => r.transcript);
        step.transcript = alts[0] || '';
        const target = normalizeKo(step.phrase);
        const matched = alts.some(a => {
          const n = normalizeKo(a);
          return n === target || (target.length >= 2 && (n.includes(target) || target.includes(n)));
        });
        if (matched) {
          s.answered = true;
          s.lastOk = true;
          s.correctCount += 1;
          s.lastFeedback = `Great pronunciation! Heard "${step.transcript}".`;
          recordWordResult(step.word, true, 2);
        } else {
          showToast(`Heard "${step.transcript}" — try once more or tap "I Said It ✓"`);
        }
        renderSession();
      };
      rec.onerror = () => {
        s.listening = false;
        showToast('Could not hear mic — try again or use "I Said It ✓"');
        renderSession();
      };
      rec.onend = () => {
        if (s && s.listening) {
          s.listening = false;
          renderSession();
        }
      };
      rec.start();
    } catch (e) {
      s.listening = false;
      showToast('Mic unavailable — use "I Said It ✓"');
      renderSession();
    }
  }

  async function boot() {
    loadState();
    initVoices();

    document.getElementById('romToggleBtn').addEventListener('click', () => {
      state.showRom = !state.showRom;
      saveState();
      render();
      if (state.session) renderSession();
    });

    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.tab;
        render();
        window.scrollTo(0, 0);
      });
    });

    try {
      const [nRes, vRes, aRes] = await Promise.all([
        fetch('./vocab/nouns.json', { cache: 'no-cache' }),
        fetch('./vocab/verbs.json', { cache: 'no-cache' }),
        fetch('./vocab/adjectives.json', { cache: 'no-cache' })
      ]);
      if (!nRes.ok || !vRes.ok || !aRes.ok) {
        throw new Error('Could not fetch vocabulary files');
      }
      const [nouns, verbs, adjs] = await Promise.all([nRes.json(), vRes.json(), aRes.json()]);
      cachedBaseData = { nouns, verbs, adjs };
      rebuildWordLists(nouns, verbs, adjs);
      render();
    } catch (err) {
      document.getElementById('mainContent').innerHTML = `
        <div class="card" style="text-align:center;padding:28px;">
          <h2 style="margin:0 0 8px;">Could Not Load Vocabulary Files</h2>
          <p style="color:var(--text-muted);font-size:14px;line-height:1.5;">
            Make sure the <strong>vocab/</strong> folder (<strong>nouns.json</strong>, <strong>verbs.json</strong>, <strong>adjectives.json</strong>) is uploaded next to <strong>index.html</strong> on GitHub Pages.
          </p>
        </div>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
