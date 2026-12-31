import { FIREBASE_CONFIG } from './firebase-config.js';

const STORAGE_KEY = 'hangul_quest_state_v3';
const LEGACY_KEY = 'hangul_quest_state_v2';
const FIREBASE_CDN = 'https://www.gstatic.com/firebasejs/13.5.1';

const PACES = {
  casual: { key: 'casual', label: 'Casual', desc: '10/ch', nouns: 5, verbs: 3, adjs: 2 },
  standard: { key: 'standard', label: 'Standard', desc: '20/ch', nouns: 10, verbs: 6, adjs: 4 },
  intensive: { key: 'intensive', label: 'Intensive', desc: '30/ch', nouns: 15, verbs: 9, adjs: 6 }
};

const LANGS = {
  ko: {
    code: 'ko',
    name: 'Korean',
    native: '한국어',
    flag: '🇰🇷',
    appTitle: 'Hangul Quest',
    badge: '한',
    badgeCls: '',
    heroCls: '',
    speechLang: 'ko-KR',
    voiceRegex: /yuna|sora|google|apple/i,
    testPhrase: '안녕하세요',
    toggleOn: 'ROM ON',
    toggleOff: 'ROM OFF',
    heroKicker: '5:3:2 Korean Study Path',
    lvl1Name: 'Study & Conjugate',
    lvl1Sub: 'Cards + rules',
    lvl3Sub: 'SOV sentences',
    drillConjTitle: 'Conjugation Trainer',
    drillConjDesc: 'Drill -아/어요 and -(스)ㅂ니다 / -(스)ㅂ니까? forms',
    searchPlaceholder: 'Search Hangul, English, or romanization...',
    importHint: 'Paste one word per line using Hangul | English | type (noun, verb, or adj).',
    importExample: '고양이 | cat | noun<br>수영하다 | to swim | verb<br>행복하다 | to be happy | adj',
    files: {
      nouns: './vocab/nouns.json',
      verbs: './vocab/verbs.json',
      adjs: './vocab/adjectives.json'
    }
  },
  sv: {
    code: 'sv',
    name: 'Swedish',
    native: 'Svenska',
    flag: '🇸🇪',
    appTitle: 'Svenska Quest',
    badge: 'SV',
    badgeCls: 'sv',
    heroCls: 'sv',
    speechLang: 'sv-SE',
    voiceRegex: /alva|oskar|klara|google|apple/i,
    testPhrase: 'Hej, hur mår du idag?',
    toggleOn: 'HINTS ON',
    toggleOff: 'HINTS OFF',
    heroKicker: '5:3:2 Swedish Study Path',
    lvl1Name: 'Study & Inflect',
    lvl1Sub: 'Cards + forms',
    lvl3Sub: 'Word order',
    drillConjTitle: 'Grammar & Verb Trainer',
    drillConjDesc: 'Drill verb tenses, en/ett noun forms & adjective agreement',
    searchPlaceholder: 'Search Swedish, English, or forms...',
    importHint: 'Paste one word per line using Swedish | English | type (noun, verb, or adj).',
    importExample: 'katt | cat | noun<br>simma | to swim | verb<br>lycklig | happy | adj',
    files: {
      nouns: './vocab/sv-nouns.json',
      verbs: './vocab/sv-verbs.json',
      adjs: './vocab/sv-adjectives.json'
    }
  }
};

const CHO_ROM = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
const JUNG_ROM = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'];
const JONG_ROM = ['','k','k','k','n','n','n','t','l','k','m','l','l','l','l','l','m','p','p','t','t','ng','t','t','k','t','p','t'];
const LIAISON = { 1: 'g', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b', 19: 's', 21: 'ng' };

function emptyLangBucket() {
  return {
    pace: 'standard',
    xp: 0,
    mastery: {},
    completedLevels: {},
    customWords: [],
    chapterPage: 0,
    resetAt: 0
  };
}

const state = {
  lang: 'ko',
  tab: 'learn',
  showRom: true,
  speechRate: 0.92,
  streak: 1,
  lastStudyDate: '',
  updatedAt: 0,
  langData: {
    ko: emptyLangBucket(),
    sv: emptyLangBucket()
  },
  vaultFilter: 'all',
  vaultSearch: '',
  vaultLimit: 60,
  allWords: [],
  nouns: [],
  verbs: [],
  adjs: [],
  wordMap: new Map(),
  session: null,
  voices: { ko: null, sv: null },
  recognition: null,
  cloud: {
    configured: false,
    ready: false,
    user: null,
    status: 'guest',
    lastSyncedAt: 0,
    authMode: 'signin',
    authError: '',
    authInfo: '',
    busy: false
  }
};

const vocabCache = { ko: null, sv: null };
let fb = null;
let unsubSnapshot = null;
let syncTimer = null;
let didInitialMergeUid = null;

function isFirebaseConfigured() {
  return !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.authDomain);
}

function curLangCfg() {
  return LANGS[state.lang] || LANGS.ko;
}

function curBucket() {
  if (!state.langData[state.lang]) state.langData[state.lang] = emptyLangBucket();
  return state.langData[state.lang];
}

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

function enrichWord(raw, pos, lang) {
  const word = (raw.word || raw.ko || '').trim();
  const en = (raw.en || '').trim();

  if (lang === 'ko') {
    const rom = raw.rom || romanizeKo(word);
    const irr = raw.irr || '';
    const conj = (pos === 'verb' || pos === 'adj') ? conjugateKorean(word, irr) : null;
    const b = hasBatchim(word);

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
        ex = `여기에 ${word}${b ? '이' : '가'} 있어요.`;
        exEn = `There is ${en.split(',')[0].trim()} here.`;
      } else if (pos === 'verb') {
        ex = `저는 오늘 ${conj.yo}.`;
        exEn = `Today I ${en.split(',')[0].replace(/^to\s+/i, '').trim()}.`;
      } else {
        ex = `이것이 정말 ${conj.yo}.`;
        exEn = `This is really ${en.split(',')[0].replace(/^to be\s+/i, '').trim()}.`;
      }
    }

    return { id: `${pos}_${word}`, lang: 'ko', word, ko: word, rom, hint: rom, en, pos, irr, usage, ex, exEn, conj };
  }

  if (pos === 'noun') {
    const art = raw.art || 'en';
    const def = raw.def || (art === 'ett' ? (word.endsWith('e') ? word + 't' : word + 'et') : (word.endsWith('a') ? word + 'n' : word + 'en'));
    const pl = raw.pl || (word.endsWith('a') ? word.slice(0, -1) + 'or' : word + 'ar');
    const plDef = raw.plDef || (pl === '-' ? '-' : pl + 'na');
    const isPluralOnly = pl === word && def === plDef;
    const hint = isPluralOnly ? `plural · ${def}` : `${art} ${word} · ${def}`;
    const usage = raw.usage || `${art.toUpperCase()}-word: ${art} ${word} → ${def}${pl !== '-' ? `, ${pl}, ${plDef}` : ''}.`;
    const ex = raw.ex || `Det finns ${art} ${word} här.`;
    const exEn = raw.exEn || `There is a ${en.split(',')[0].trim()} here.`;
    return { id: `${pos}_${word}`, lang: 'sv', word, ko: word, rom: '', hint, en, pos, sv: { art, def, pl, plDef, isPluralOnly }, usage, ex, exEn, conj: null };
  }

  if (pos === 'verb') {
    const group = raw.group || 'Group 1 (-ar)';
    const pres = raw.pres || (word.endsWith('a') ? word + 'r' : word + 'er');
    const past = raw.past || (word.endsWith('a') ? word + 'de' : word + 'de');
    const sup = raw.sup || (word.endsWith('a') ? word + 't' : word + 't');
    const imp = raw.imp || (word + '!');
    const hint = `${pres} · ${past} · ${sup}`;
    const usage = raw.usage || `${group}: att ${word} → ${pres} (present), ${past} (past), har ${sup} (supine).`;
    const ex = raw.ex || `Jag ${pres} varje dag.`;
    const exEn = raw.exEn || `I ${en.split(',')[0].replace(/^to\s+/i, '').trim()} every day.`;
    return { id: `${pos}_${word}`, lang: 'sv', word, ko: word, rom: '', hint, en, pos, sv: { group, pres, past, sup, imp }, usage, ex, exEn, conj: null };
  }

  const ett = raw.ett || (word.endsWith('t') ? word : word + 't');
  const pl = raw.pl || (word.endsWith('a') ? word : word + 'a');
  const hint = (word === ett && word === pl) ? 'indeclinable' : `${word} / ${ett} / ${pl}`;
  const usage = raw.usage || `Adjective agreement: ${word} (en), ${ett} (ett), ${pl} (plural/definite).`;
  const ex = raw.ex || `Det här är väldigt ${ett}.`;
  const exEn = raw.exEn || `This is very ${en.split(',')[0].trim()}.`;
  return { id: `${pos}_${word}`, lang: 'sv', word, ko: word, rom: '', hint, en, pos, sv: { ett, pl }, usage, ex, exEn, conj: null };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

function exportPersistableState() {
  return {
    lang: state.lang,
    showRom: state.showRom,
    speechRate: state.speechRate,
    streak: state.streak,
    lastStudyDate: state.lastStudyDate,
    updatedAt: state.updatedAt || Date.now(),
    langData: {
      ko: state.langData.ko || emptyLangBucket(),
      sv: state.langData.sv || emptyLangBucket()
    }
  };
}

function mergeLangBucket(localB, cloudB, preferCloudPrefs) {
  const l = { ...emptyLangBucket(), ...(localB || {}) };
  const c = { ...emptyLangBucket(), ...(cloudB || {}) };
  const lReset = l.resetAt || 0;
  const cReset = c.resetAt || 0;

  if (cReset > lReset) {
    return { ...c, resetAt: cReset };
  }
  if (lReset > cReset) {
    return { ...l, resetAt: lReset };
  }

  const mastery = { ...c.mastery };
  Object.entries(l.mastery || {}).forEach(([k, lv]) => {
    const cv = mastery[k];
    if (!cv) {
      mastery[k] = lv;
    } else {
      mastery[k] = {
        level: Math.max(lv.level || 0, cv.level || 0),
        correct: Math.max(lv.correct || 0, cv.correct || 0),
        wrong: Math.max(lv.wrong || 0, cv.wrong || 0),
        lastSeen: Math.max(lv.lastSeen || 0, cv.lastSeen || 0)
      };
    }
  });

  const completedLevels = { ...(c.completedLevels || {}), ...(l.completedLevels || {}) };
  const seenCustom = new Set();
  const customWords = [];
  [...(c.customWords || []), ...(l.customWords || [])].forEach(item => {
    const key = `${item.pos || 'noun'}_${item.word || item.ko || ''}`;
    if (!seenCustom.has(key) && (item.word || item.ko)) {
      seenCustom.add(key);
      customWords.push(item);
    }
  });

  return {
    pace: preferCloudPrefs ? (c.pace || l.pace) : (l.pace || c.pace),
    xp: Math.max(l.xp || 0, c.xp || 0),
    mastery,
    completedLevels,
    customWords,
    chapterPage: preferCloudPrefs ? (c.chapterPage || 0) : (l.chapterPage || 0),
    resetAt: Math.max(lReset, cReset)
  };
}

function mergeFullProgress(localObj, cloudObj) {
  const cloudNewer = (cloudObj.updatedAt || 0) > (localObj.updatedAt || 0);
  const lastStudyDate = [localObj.lastStudyDate || '', cloudObj.lastStudyDate || ''].sort().pop() || '';
  return {
    lang: cloudNewer ? (LANGS[cloudObj.lang] ? cloudObj.lang : localObj.lang) : localObj.lang,
    showRom: cloudNewer && typeof cloudObj.showRom === 'boolean' ? cloudObj.showRom : localObj.showRom,
    speechRate: cloudNewer && typeof cloudObj.speechRate === 'number' ? cloudObj.speechRate : localObj.speechRate,
    streak: Math.max(localObj.streak || 1, cloudObj.streak || 1),
    lastStudyDate,
    updatedAt: Math.max(localObj.updatedAt || 0, cloudObj.updatedAt || 0, Date.now()),
    langData: {
      ko: mergeLangBucket(localObj.langData && localObj.langData.ko, cloudObj.langData && cloudObj.langData.ko, cloudNewer),
      sv: mergeLangBucket(localObj.langData && localObj.langData.sv, cloudObj.langData && cloudObj.langData.sv, cloudNewer)
    }
  };
}

function applyPersistableState(data) {
  if (!data) return;
  if (data.lang && LANGS[data.lang]) state.lang = data.lang;
  if (typeof data.showRom === 'boolean') state.showRom = data.showRom;
  if (typeof data.speechRate === 'number') state.speechRate = data.speechRate;
  if (typeof data.streak === 'number') state.streak = data.streak;
  if (typeof data.lastStudyDate === 'string') state.lastStudyDate = data.lastStudyDate;
  if (typeof data.updatedAt === 'number') state.updatedAt = data.updatedAt;
  if (data.langData && typeof data.langData === 'object') {
    ['ko', 'sv'].forEach(code => {
      if (data.langData[code]) {
        state.langData[code] = { ...emptyLangBucket(), ...data.langData[code] };
      }
    });
  }
}

function saveLocalOnly() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(exportPersistableState()));
  } catch (e) {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      applyPersistableState(JSON.parse(raw));
      return;
    }

    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const p = JSON.parse(legacy);
      if (typeof p.showRom === 'boolean') state.showRom = p.showRom;
      if (typeof p.speechRate === 'number') state.speechRate = p.speechRate;
      if (typeof p.streak === 'number') state.streak = p.streak;
      if (typeof p.lastStudyDate === 'string') state.lastStudyDate = p.lastStudyDate;
      state.langData.ko = {
        pace: (p.pace && PACES[p.pace]) ? p.pace : 'standard',
        xp: typeof p.xp === 'number' ? p.xp : 0,
        mastery: (p.mastery && typeof p.mastery === 'object') ? p.mastery : {},
        completedLevels: (p.completedLevels && typeof p.completedLevels === 'object') ? p.completedLevels : {},
        customWords: Array.isArray(p.customWords) ? p.customWords : [],
        chapterPage: 0
      };
      state.updatedAt = Date.now();
      saveLocalOnly();
    }
  } catch (e) {}
}

function saveState(skipCloud = false) {
  state.updatedAt = Date.now();
  saveLocalOnly();
  if (!skipCloud && state.cloud.user && fb) {
    scheduleCloudPush();
  }
}

function scheduleCloudPush(immediate = false) {
  if (!state.cloud.user || !fb) return;
  clearTimeout(syncTimer);
  state.cloud.status = 'syncing';
  syncTimer = setTimeout(() => {
    pushToCloud();
  }, immediate ? 0 : 700);
}

async function pushToCloud() {
  if (!state.cloud.user || !fb) return;
  try {
    const ref = fb.doc(fb.db, 'users', state.cloud.user.uid);
    const payload = exportPersistableState();
    await fb.setDoc(ref, {
      ...payload,
      email: state.cloud.user.email || '',
      displayName: state.cloud.user.displayName || ''
    });
    state.cloud.status = 'synced';
    state.cloud.lastSyncedAt = Date.now();
    updateTopbar();
    if (state.tab === 'profile') render();
  } catch (err) {
    state.cloud.status = 'offline';
    updateTopbar();
  }
}

function friendlyAuthError(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'That email already has an account. Try signing in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in window was closed before completing.';
  }
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return 'Your browser blocked the Google pop-up. Use Email & Password below or allow pop-ups in Safari.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Add this website domain under Firebase → Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/network-request-failed') {
    return 'No internet connection. Your progress is still saved locally on this device.';
  }
  return (err && err.message) ? err.message : 'Could not complete sign-in. Please try again.';
}

async function initCloudSync() {
  state.cloud.configured = isFirebaseConfigured();
  if (!state.cloud.configured) {
    state.cloud.status = 'unconfigured';
    updateTopbar();
    return;
  }

  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${FIREBASE_CDN}/firebase-app.js`),
      import(`${FIREBASE_CDN}/firebase-auth.js`),
      import(`${FIREBASE_CDN}/firebase-firestore.js`)
    ]);
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    const auth = authMod.getAuth(app);
    const db = fsMod.getFirestore(app);
    fb = {
      app,
      auth,
      db,
      GoogleAuthProvider: authMod.GoogleAuthProvider,
      signInWithPopup: authMod.signInWithPopup,
      signInWithEmailAndPassword: authMod.signInWithEmailAndPassword,
      createUserWithEmailAndPassword: authMod.createUserWithEmailAndPassword,
      sendPasswordResetEmail: authMod.sendPasswordResetEmail,
      signOut: authMod.signOut,
      onAuthStateChanged: authMod.onAuthStateChanged,
      doc: fsMod.doc,
      getDoc: fsMod.getDoc,
      setDoc: fsMod.setDoc,
      onSnapshot: fsMod.onSnapshot
    };
    state.cloud.ready = true;

    fb.onAuthStateChanged(fb.auth, async user => {
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }
      state.cloud.user = user || null;
      if (!user) {
        didInitialMergeUid = null;
        state.cloud.status = 'guest';
        updateTopbar();
        if (state.tab === 'profile') render();
        return;
      }

      state.cloud.status = 'syncing';
      updateTopbar();
      await attachUserCloudSync(user);
    });
  } catch (err) {
    state.cloud.status = 'offline';
    updateTopbar();
  }
}

async function attachUserCloudSync(user) {
  if (!fb || !user) return;
  const ref = fb.doc(fb.db, 'users', user.uid);
  try {
    if (didInitialMergeUid !== user.uid) {
      const snap = await fb.getDoc(ref);
      const prevLang = state.lang;
      if (snap.exists()) {
        const merged = mergeFullProgress(exportPersistableState(), snap.data());
        applyPersistableState(merged);
        saveLocalOnly();
        await pushToCloud();
      } else {
        await pushToCloud();
      }
      didInitialMergeUid = user.uid;
      if (state.lang !== prevLang) {
        await loadLanguageData(state.lang);
      } else if (vocabCache[state.lang]) {
        const d = vocabCache[state.lang];
        rebuildWordLists(d.nouns, d.verbs, d.adjs);
      }
      render();
    }

    unsubSnapshot = fb.onSnapshot(ref, async snap => {
      if (!snap.exists()) return;
      const incoming = snap.data();
      if ((incoming.updatedAt || 0) <= (state.updatedAt || 0)) {
        state.cloud.status = 'synced';
        state.cloud.lastSyncedAt = Date.now();
        updateTopbar();
        return;
      }
      const prevLang = state.lang;
      const merged = mergeFullProgress(exportPersistableState(), incoming);
      applyPersistableState(merged);
      saveLocalOnly();
      state.cloud.status = 'synced';
      state.cloud.lastSyncedAt = Date.now();
      if (state.lang !== prevLang) {
        await loadLanguageData(state.lang);
      } else if (vocabCache[state.lang]) {
        const d = vocabCache[state.lang];
        rebuildWordLists(d.nouns, d.verbs, d.adjs);
      }
      if (!state.session) render();
      else updateTopbar();
    }, () => {
      state.cloud.status = 'offline';
      updateTopbar();
    });
  } catch (err) {
    state.cloud.status = 'offline';
    updateTopbar();
  }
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
  const b = curBucket();
  return b.mastery[word.id] || b.mastery[word.word] || { level: 0, correct: 0, wrong: 0, lastSeen: 0 };
}

function getMasteryLabel(word) {
  const m = getMastery(word);
  if (m.level >= 3) return { text: 'Mastered', cls: 'status-mastered' };
  if (m.level >= 1) return { text: 'Learning', cls: 'status-learning' };
  return { text: 'New', cls: 'status-new' };
}

function recordWordResult(word, ok, promoteMin = 1) {
  const b = curBucket();
  const m = { ...getMastery(word) };
  m.lastSeen = Date.now();
  if (ok) {
    m.correct += 1;
    m.level = Math.min(4, Math.max(m.level + 1, promoteMin));
    b.xp += 10;
  } else {
    m.wrong += 1;
    m.level = Math.max(1, m.level - 1);
  }
  b.mastery[word.id] = m;
  touchStreak();
  saveState();
  updateTopbar();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function initVoices() {
  if (!('speechSynthesis' in window)) return;
  const pick = () => {
    const voices = window.speechSynthesis.getVoices() || [];
    ['ko', 'sv'].forEach(code => {
      const cfg = LANGS[code];
      const prefix = cfg.speechLang.slice(0, 2);
      state.voices[code] =
        voices.find(v => v.lang === cfg.speechLang && cfg.voiceRegex.test(v.name)) ||
        voices.find(v => v.lang && v.lang.toLowerCase().startsWith(prefix)) ||
        null;
    });
  };
  pick();
  window.speechSynthesis.onvoiceschanged = pick;
}

function speakText(text, slow = false) {
  if (!('speechSynthesis' in window)) {
    showToast('Speech audio not supported in this browser');
    return;
  }
  const cfg = curLangCfg();
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = cfg.speechLang;
    u.rate = slow ? 0.64 : state.speechRate;
    if (state.voices[state.lang]) u.voice = state.voices[state.lang];
    window.speechSynthesis.speak(u);
  } catch (e) {}
}

function rebuildWordLists(baseNouns, baseVerbs, baseAdjs) {
  const lang = state.lang;
  const seen = new Set();
  const nouns = [];
  const verbs = [];
  const adjs = [];

  const addItem = (item, pos) => {
    const w = (item && (item.word || item.ko) || '').trim();
    if (!w || seen.has(`${pos}_${w}`)) return;
    seen.add(`${pos}_${w}`);
    const enriched = enrichWord(item, pos, lang);
    if (pos === 'noun') nouns.push(enriched);
    else if (pos === 'verb') verbs.push(enriched);
    else adjs.push(enriched);
  };

  baseNouns.forEach(w => addItem(w, 'noun'));
  baseVerbs.forEach(w => addItem(w, 'verb'));
  baseAdjs.forEach(w => addItem(w, 'adj'));
  curBucket().customWords.forEach(w => addItem(w, w.pos || 'noun'));

  state.nouns = nouns;
  state.verbs = verbs;
  state.adjs = adjs;
  state.allWords = [...nouns, ...verbs, ...adjs];
  state.wordMap = new Map(state.allWords.map(w => [w.id, w]));
}

function buildChapters() {
  const b = curBucket();
  const cfg = PACES[b.pace] || PACES.standard;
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
      id: `${b.pace}_ch_${chNum}`,
      words,
      counts: { n: chNouns.length, v: chVerbs.length, a: chAdjs.length }
    });

    recentPool = recentPool.concat(words);
    if (chNum % 3 === 0) {
      items.push({
        type: 'checkpoint',
        num: chNum / 3,
        afterChapter: chNum,
        id: `${b.pace}_cp_${chNum / 3}`,
        words: recentPool.slice()
      });
      recentPool = [];
    }
  }
  return items;
}

function updateTopbar() {
  const cfg = curLangCfg();
  const b = curBucket();
  const badgeEl = document.getElementById('brandBadge');
  const nameEl = document.getElementById('brandName');
  badgeEl.textContent = cfg.badge;
  badgeEl.className = `brand-badge ${cfg.badgeCls}`.trim();
  nameEl.textContent = cfg.appTitle;

  const romBtn = document.getElementById('romToggleBtn');
  romBtn.textContent = state.showRom ? cfg.toggleOn : cfg.toggleOff;
  romBtn.classList.toggle('active', state.showRom);
  document.getElementById('streakCount').textContent = state.streak;
  document.getElementById('xpCount').textContent = b.xp;

  const accBtn = document.getElementById('accountTopBtn');
  if (accBtn) {
    if (state.cloud.user) {
      const label = (state.cloud.user.displayName || state.cloud.user.email || 'Account').split(/[\s@]/)[0];
      accBtn.textContent = `✓ ${label}`;
      accBtn.classList.add('signed-in');
    } else {
      accBtn.textContent = 'Sign In';
      accBtn.classList.remove('signed-in');
    }
  }
}

function render() {
  updateTopbar();
  document.querySelectorAll('.nav-item, .side-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });
  const main = document.getElementById('mainContent');
  if (state.tab === 'learn') renderLearn(main);
  else if (state.tab === 'review') renderReview(main);
  else if (state.tab === 'vault') renderVault(main);
  else renderProfile(main);
}

function renderLearn(container) {
  const cfgLang = curLangCfg();
  const b = curBucket();
  const items = buildChapters();
  const masteredCount = state.allWords.filter(w => getMastery(w).level >= 3).length;
  const learningCount = state.allWords.filter(w => {
    const l = getMastery(w).level;
    return l >= 1 && l < 3;
  }).length;
  const pct = state.allWords.length ? Math.round((masteredCount / state.allWords.length) * 100) : 0;

  const perPage = 12;
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  if (b.chapterPage >= totalPages) b.chapterPage = totalPages - 1;
  const slice = items.slice(b.chapterPage * perPage, (b.chapterPage + 1) * perPage);
  const paceCfg = PACES[b.pace] || PACES.standard;

  container.innerHTML = `
    <div class="hero-card ${cfgLang.heroCls}">
      <div class="hero-top">
        <div>
          <div class="hero-kicker">${cfgLang.flag} ${cfgLang.heroKicker}</div>
          <h1 class="hero-title">${state.allWords.length.toLocaleString()} Everyday Words</h1>
          <p class="hero-sub">${masteredCount} mastered · ${learningCount} learning · ${paceCfg.nouns}N / ${paceCfg.verbs}V / ${paceCfg.adjs}A per chapter</p>
        </div>
        <div style="font-size:24px;font-weight:900;">${pct}%</div>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="pace-switcher">
        ${Object.values(PACES).map(p => `
          <button class="pace-btn ${b.pace === p.key ? 'active' : ''}" data-pace="${p.key}" type="button">
            ${p.label}<br><span style="font-size:10px;opacity:0.85;">${p.desc}</span>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="chapter-pager">
      <button class="btn btn-outline btn-sm" id="prevPageBtn" type="button" ${b.chapterPage === 0 ? 'disabled' : ''}>← Prev</button>
      <span style="font-size:13px;font-weight:800;color:var(--text-muted);">Section ${b.chapterPage + 1} / ${totalPages}</span>
      <button class="btn btn-outline btn-sm" id="nextPageBtn" type="button" ${b.chapterPage >= totalPages - 1 ? 'disabled' : ''}>Next →</button>
    </div>

    <div class="chapter-list">
      ${slice.map(item => {
        if (item.type === 'checkpoint') {
          const done = !!b.completedLevels[item.id];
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

        const lvlDone = [1, 2, 3, 4].map(n => !!b.completedLevels[`${item.id}_l${n}`]);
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
              ${preview.map(w => `<span class="preview-chip">${escapeHtml(w.word)}</span>`).join('')}
              ${item.words.length > 6 ? `<span class="preview-chip">+${item.words.length - 6} more</span>` : ''}
            </div>
            <div class="level-grid">
              <button class="level-btn ${lvlDone[0] ? 'done' : ''}" data-ch="${item.id}" data-lvl="1" type="button">
                <div class="level-num">${lvlDone[0] ? '✓' : '1'}</div>
                <div class="level-info"><div class="level-name">${cfgLang.lvl1Name}</div><div class="level-sub">${cfgLang.lvl1Sub}</div></div>
              </button>
              <button class="level-btn ${lvlDone[1] ? 'done' : ''}" data-ch="${item.id}" data-lvl="2" type="button">
                <div class="level-num">${lvlDone[1] ? '✓' : '2'}</div>
                <div class="level-info"><div class="level-name">Listen & Choose</div><div class="level-sub">Audio + forms</div></div>
              </button>
              <button class="level-btn ${lvlDone[2] ? 'done' : ''}" data-ch="${item.id}" data-lvl="3" type="button">
                <div class="level-num">${lvlDone[2] ? '✓' : '3'}</div>
                <div class="level-info"><div class="level-name">Blanks & Build</div><div class="level-sub">${cfgLang.lvl3Sub}</div></div>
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
      b.pace = btn.dataset.pace;
      b.chapterPage = 0;
      saveState();
      render();
      showToast(`Pace set to ${PACES[b.pace].label}`);
    });
  });

  const prevBtn = container.querySelector('#prevPageBtn');
  const nextBtn = container.querySelector('#nextPageBtn');
  if (prevBtn) prevBtn.addEventListener('click', () => { if (b.chapterPage > 0) { b.chapterPage--; saveState(); render(); window.scrollTo(0, 0); } });
  if (nextBtn) nextBtn.addEventListener('click', () => { if (b.chapterPage < totalPages - 1) { b.chapterPage++; saveState(); render(); window.scrollTo(0, 0); } });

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
  const cfgLang = curLangCfg();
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
  const grammarPool = state.lang === 'ko' ? fallbackPool.filter(w => w.pos !== 'noun') : fallbackPool;
  const grammarFinal = grammarPool.length >= 6 ? grammarPool : [...state.verbs.slice(0, 15), ...state.adjs.slice(0, 10)];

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
          <div><div class="drill-title">Smart Spaced Review</div><div class="drill-desc">Prioritizes weak & learning ${cfgLang.name} words across all exercises</div></div>
        </div>
        <span style="font-weight:800;color:var(--primary);">Start →</span>
      </button>

      <button class="drill-card" id="drillConj" type="button">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="drill-icon">⚡</div>
          <div><div class="drill-title">${cfgLang.drillConjTitle}</div><div class="drill-desc">${cfgLang.drillConjDesc}</div></div>
        </div>
        <span style="font-weight:800;color:var(--primary);">Start →</span>
      </button>

      <button class="drill-card" id="drillListen" type="button">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="drill-icon">🎧</div>
          <div><div class="drill-title">Listening Sprint</div><div class="drill-desc">Hear ${cfgLang.name} audio and match the right meaning</div></div>
        </div>
        <span style="font-weight:800;color:var(--primary);">Start →</span>
      </button>

      <button class="drill-card" id="drillBuild" type="button">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="drill-icon">🧩</div>
          <div><div class="drill-title">Sentence Builder & Blanks</div><div class="drill-desc">Fill missing words and assemble natural ${cfgLang.name} sentences</div></div>
        </div>
        <span style="font-weight:800;color:var(--primary);">Start →</span>
      </button>

      <button class="drill-card" id="drillSpeak" type="button">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="drill-icon">🎙️</div>
          <div><div class="drill-title">Speaking Practice</div><div class="drill-desc">Pronounce ${cfgLang.name} words & sentences aloud with voice check</div></div>
        </div>
        <span style="font-weight:800;color:var(--primary);">Start →</span>
      </button>
    </div>
  `;

  container.querySelector('#drillSmart').addEventListener('click', () => startMixedDrill('Smart Review', fallbackPool, null, 12, 'mixed'));
  container.querySelector('#drillConj').addEventListener('click', () => startMixedDrill(cfgLang.drillConjTitle, grammarFinal, null, 12, 'conjugate'));
  container.querySelector('#drillListen').addEventListener('click', () => startMixedDrill('Listening Sprint', fallbackPool, null, 10, 'listen'));
  container.querySelector('#drillBuild').addEventListener('click', () => startMixedDrill('Sentence Builder', fallbackPool, null, 10, 'sentence'));
  container.querySelector('#drillSpeak').addEventListener('click', () => startMixedDrill('Speaking Practice', fallbackPool, null, 8, 'speak'));
}

function renderVault(container) {
  const cfgLang = curLangCfg();
  const q = state.vaultSearch.trim().toLowerCase();
  const filtered = state.allWords.filter(w => {
    if (state.vaultFilter === 'noun' && w.pos !== 'noun') return false;
    if (state.vaultFilter === 'verb' && w.pos !== 'verb') return false;
    if (state.vaultFilter === 'adj' && w.pos !== 'adj') return false;
    if (state.vaultFilter === 'learning' && !(getMastery(w).level >= 1 && getMastery(w).level < 3)) return false;
    if (state.vaultFilter === 'mastered' && !(getMastery(w).level >= 3)) return false;
    if (!q) return true;
    return w.word.toLowerCase().includes(q) || w.en.toLowerCase().includes(q) || (w.hint || '').toLowerCase().includes(q);
  });

  const visible = filtered.slice(0, state.vaultLimit);

  container.innerHTML = `
    <div class="section-header">
      <h1 class="section-title">Word Vault (${state.allWords.length})</h1>
      <button class="btn btn-primary btn-sm" id="openImportBtn" type="button">+ Import Words</button>
    </div>

    <input id="vaultSearchInput" class="search-input" type="search" placeholder="${escapeHtml(cfgLang.searchPlaceholder)}" value="${escapeHtml(state.vaultSearch)}" />

    <div class="filter-row">
      <button class="filter-pill ${state.vaultFilter === 'all' ? 'active' : ''}" data-filter="all" type="button">All (${state.allWords.length})</button>
      <button class="filter-pill ${state.vaultFilter === 'noun' ? 'active' : ''}" data-filter="noun" type="button">Nouns (${state.nouns.length})</button>
      <button class="filter-pill ${state.vaultFilter === 'verb' ? 'active' : ''}" data-filter="verb" type="button">Verbs (${state.verbs.length})</button>
      <button class="filter-pill ${state.vaultFilter === 'adj' ? 'active' : ''}" data-filter="adj" type="button">Adjectives (${state.adjs.length})</button>
      <button class="filter-pill ${state.vaultFilter === 'learning' ? 'active' : ''}" data-filter="learning" type="button">Learning</button>
      <button class="filter-pill ${state.vaultFilter === 'mastered' ? 'active' : ''}" data-filter="mastered" type="button">Mastered</button>
    </div>

    <div class="vault-list" id="vaultList">
      ${visible.length === 0 ? `<div class="card" style="text-align:center;color:var(--text-muted);padding:32px;grid-column:1/-1;">No matching words found.</div>` : visible.map(w => {
        const st = getMasteryLabel(w);
        return `
          <div class="word-row" data-word-id="${escapeHtml(w.id)}">
            <div class="word-row-main">
              <div class="word-row-top">
                <span class="word-ko">${escapeHtml(w.word)}</span>
                ${state.showRom && w.hint ? `<span class="word-rom">${escapeHtml(w.hint)}</span>` : ''}
              </div>
              <div class="word-en">${escapeHtml(w.en)}</div>
            </div>
            <div class="word-row-right">
              <span class="status-pill ${st.cls}">${st.text}</span>
              <button class="audio-btn" data-speak="${escapeHtml(w.word)}" type="button" aria-label="Listen">🔊</button>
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
      speakText(btn.dataset.speak, false);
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

function renderAccountCard() {
  if (!state.cloud.configured) {
    return `
      <div class="card account-card" style="margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="font-size:15px;font-weight:800;">☁️ Cross-Device Account Sync</div>
          <span class="sync-badge warn">Setup Needed</span>
        </div>
        <p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.45;">
          Your progress is currently saved on this device. Paste your free Firebase web config into <strong>firebase-config.js</strong> on GitHub to enable Google & Email login across your iPhone, Android, Mac, and PC.
        </p>
        <button class="btn btn-soft btn-sm" id="openAuthModalBtn" type="button">View Setup & Sign-In Preview</button>
      </div>
    `;
  }

  if (state.cloud.user) {
    const u = state.cloud.user;
    const name = u.displayName || (u.email ? u.email.split('@')[0] : 'Learner');
    const initial = (name[0] || 'U').toUpperCase();
    const badgeMap = {
      synced: { cls: 'ok', txt: 'Synced ✓' },
      syncing: { cls: 'busy', txt: 'Syncing...' },
      offline: { cls: 'warn', txt: 'Offline (Local Saved)' }
    };
    const b = badgeMap[state.cloud.status] || badgeMap.synced;

    return `
      <div class="card account-card" style="margin-bottom:14px;">
        <div class="account-user-row">
          <div class="avatar-circle">
            ${u.photoURL ? `<img src="${escapeHtml(u.photoURL)}" alt="" referrerpolicy="no-referrer" />` : escapeHtml(initial)}
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:16px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(name)}</div>
            <div style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(u.email || '')}</div>
          </div>
          <span class="sync-badge ${b.cls}">${b.txt}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-soft btn-sm" id="syncNowBtn" type="button">Sync Now</button>
          <button class="btn btn-outline btn-sm" id="signOutBtn" type="button">Sign Out</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="card account-card" style="margin-bottom:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="font-size:15px;font-weight:800;">☁️ Sync Across Devices</div>
        <span class="sync-badge">Guest Mode</span>
      </div>
      <p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.45;">
        Sign in with Google or Email to back up your XP, streaks, and mastered words and practice seamlessly on your phone, tablet, or computer.
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="btn btn-google btn-sm" id="quickGoogleBtn" type="button">
          <svg width="16" height="16" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
          Google
        </button>
        <button class="btn btn-primary btn-sm" id="openAuthModalBtn" type="button">Email Sign In</button>
      </div>
    </div>
  `;
}

function renderProfile(container) {
  const cfgLang = curLangCfg();
  const b = curBucket();
  const nMastered = state.nouns.filter(w => getMastery(w).level >= 3).length;
  const vMastered = state.verbs.filter(w => getMastery(w).level >= 3).length;
  const aMastered = state.adjs.filter(w => getMastery(w).level >= 3).length;
  const nPct = state.nouns.length ? Math.round((nMastered / state.nouns.length) * 100) : 0;
  const vPct = state.verbs.length ? Math.round((vMastered / state.verbs.length) * 100) : 0;
  const aPct = state.adjs.length ? Math.round((aMastered / state.adjs.length) * 100) : 0;
  const fileLabel = state.lang === 'ko'
    ? 'vocab/nouns.json, vocab/verbs.json, vocab/adjectives.json'
    : 'vocab/sv-nouns.json, vocab/sv-verbs.json, vocab/sv-adjectives.json';

  container.innerHTML = `
    <div class="section-header">
      <h1 class="section-title">Profile & Sync</h1>
    </div>

    ${renderAccountCard()}

    <div class="card" style="margin-bottom:14px;">
      <div style="font-size:15px;font-weight:800;margin-bottom:4px;">Learning Language</div>
      <p style="margin:0 0 12px;font-size:13px;color:var(--text-muted);">Progress, XP, and mastered words are saved separately for each language.</p>
      <div class="lang-grid">
        ${Object.values(LANGS).map(l => `
          <button class="lang-card ${state.lang === l.code ? 'active' : ''}" data-switch-lang="${l.code}" type="button">
            <div class="lang-flag">${l.flag}</div>
            <div class="lang-title">${l.name} (${l.native})</div>
            <div class="lang-sub">1,000 words · ⚡ ${state.langData[l.code].xp} XP</div>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-box"><div class="stat-num">🔥 ${state.streak}</div><div class="stat-lbl">Day Streak</div></div>
      <div class="stat-box"><div class="stat-num">⚡ ${b.xp}</div><div class="stat-lbl">${cfgLang.name} XP</div></div>
      <div class="stat-box"><div class="stat-num">${nMastered + vMastered + aMastered}</div><div class="stat-lbl">Mastered</div></div>
    </div>

    <div class="card" style="margin-bottom:14px;">
      <div style="font-size:15px;font-weight:800;margin-bottom:12px;">${cfgLang.flag} ${cfgLang.name} Mastery</div>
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
      <div style="font-size:15px;font-weight:800;margin-bottom:10px;">${cfgLang.name} Speech Speed</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
        <button class="btn ${state.speechRate === 0.78 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="0.78" type="button">Slow</button>
        <button class="btn ${state.speechRate === 0.92 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="0.92" type="button">Natural</button>
        <button class="btn ${state.speechRate === 1.05 ? 'btn-primary' : 'btn-outline'} btn-sm" data-rate="1.05" type="button">Fast</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px;">
      <div style="font-size:15px;font-weight:800;margin-bottom:6px;">Vocabulary Source</div>
      <p style="margin:0 0 12px;font-size:13px;color:var(--text-muted);line-height:1.45;">
        Active files: <strong>${fileLabel}</strong> (${state.nouns.length}N / ${state.verbs.length}V / ${state.adjs.length}A).
      </p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-soft btn-sm" id="exportBackupBtn" type="button">Copy Progress Backup</button>
        <button class="btn btn-danger btn-sm" id="resetProgressBtn" type="button">Reset ${cfgLang.name} Progress</button>
      </div>
    </div>
  `;

  const openAuthBtn = container.querySelector('#openAuthModalBtn');
  if (openAuthBtn) openAuthBtn.addEventListener('click', () => openAuthModal('signin'));

  const quickGoogleBtn = container.querySelector('#quickGoogleBtn');
  if (quickGoogleBtn) quickGoogleBtn.addEventListener('click', handleGoogleSignIn);

  const syncNowBtn = container.querySelector('#syncNowBtn');
  if (syncNowBtn) {
    syncNowBtn.addEventListener('click', async () => {
      state.cloud.status = 'syncing';
      render();
      await pushToCloud();
      showToast('Progress synced to cloud ✓');
    });
  }

  const signOutBtn = container.querySelector('#signOutBtn');
  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      if (!fb) return;
      try {
        await fb.signOut(fb.auth);
        showToast('Signed out');
      } catch (e) {
        showToast('Could not sign out');
      }
    });
  }

  container.querySelectorAll('[data-switch-lang]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextLang = btn.dataset.switchLang;
      if (nextLang && nextLang !== state.lang) switchLanguage(nextLang);
    });
  });

  container.querySelectorAll('[data-rate]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.speechRate = Number(btn.dataset.rate);
      saveState();
      render();
      speakText(cfgLang.testPhrase, false);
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

  container.querySelector('#resetProgressBtn').addEventListener('click', async () => {
    if (confirm(`Reset all ${cfgLang.name} XP and word mastery?`)) {
      const now = Date.now();
      state.langData[state.lang] = {
        ...emptyLangBucket(),
        pace: b.pace,
        customWords: b.customWords,
        resetAt: now
      };
      state.updatedAt = now;
      clearTimeout(syncTimer);
      saveLocalOnly();
      if (state.cloud.user && fb) {
        state.cloud.status = 'syncing';
        render();
        await pushToCloud();
      } else {
        render();
      }
      showToast(`${cfgLang.name} progress reset`);
    }
  });
}

async function handleGoogleSignIn() {
  if (!state.cloud.configured || !fb) {
    openAuthModal('signin');
    return;
  }
  state.cloud.busy = true;
  state.cloud.authError = '';
  state.cloud.authInfo = '';
  try {
    const provider = new fb.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await fb.signInWithPopup(fb.auth, provider);
    closeModal();
    showToast('Signed in with Google ✓');
  } catch (err) {
    state.cloud.authError = friendlyAuthError(err);
    openAuthModal(state.cloud.authMode);
  } finally {
    state.cloud.busy = false;
  }
}

function closeModal() {
  const modal = document.getElementById('modalOverlay');
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
}

function openAuthModal(mode = 'signin') {
  state.cloud.authMode = mode;
  const modal = document.getElementById('modalOverlay');

  if (!state.cloud.configured) {
    modal.innerHTML = `
      <div class="modal-sheet">
        <div class="modal-head">
          <h2 class="modal-title">Enable Cloud Login</h2>
          <button class="close-btn" id="closeModalBtn" type="button">✕</button>
        </div>
        <p style="margin:0 0 12px;font-size:14px;color:var(--text-muted);line-height:1.5;">
          Login is built in and ready! To connect your own free Firebase backend:
        </p>
        <ol style="margin:0 0 14px;padding-left:20px;font-size:13px;line-height:1.65;color:var(--text);">
          <li>Create a free project at <strong>console.firebase.google.com</strong>.</li>
          <li>Enable <strong>Authentication → Email/Password</strong> and <strong>Google</strong>, and add your GitHub Pages domain under <strong>Authorized domains</strong>.</li>
          <li>Create a <strong>Firestore Database</strong> and paste the security rules from <strong>README.md</strong>.</li>
          <li>Paste your web app keys into <strong>firebase-config.js</strong> on GitHub and commit.</li>
        </ol>
        <button class="btn btn-primary btn-block" id="closeModalDoneBtn" type="button">Got It</button>
      </div>
    `;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    modal.querySelector('#closeModalBtn').addEventListener('click', closeModal);
    modal.querySelector('#closeModalDoneBtn').addEventListener('click', closeModal);
    modal.onclick = e => { if (e.target === modal) closeModal(); };
    return;
  }

  const isSignup = state.cloud.authMode === 'signup';
  modal.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-head">
        <h2 class="modal-title">${isSignup ? 'Create Free Account' : 'Welcome Back'}</h2>
        <button class="close-btn" id="closeModalBtn" type="button">✕</button>
      </div>

      <p style="margin:0 0 14px;font-size:13px;color:var(--text-muted);line-height:1.45;">
        Your current progress on this device will automatically merge into your account so you never lose a word.
      </p>

      ${state.cloud.authError ? `<div class="auth-error">${escapeHtml(state.cloud.authError)}</div>` : ''}
      ${state.cloud.authInfo ? `<div class="auth-info">${escapeHtml(state.cloud.authInfo)}</div>` : ''}

      <button class="btn btn-google btn-block" id="modalGoogleBtn" type="button" ${state.cloud.busy ? 'disabled' : ''}>
        <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
        Continue with Google
      </button>

      <div class="auth-divider">or with email</div>

      <div class="auth-tabs">
        <button class="auth-tab ${!isSignup ? 'active' : ''}" data-auth-mode="signin" type="button">Sign In</button>
        <button class="auth-tab ${isSignup ? 'active' : ''}" data-auth-mode="signup" type="button">Create Account</button>
      </div>

      <form id="emailAuthForm">
        <div class="field-group">
          <label class="field-label" for="authEmail">Email</label>
          <input id="authEmail" class="text-input" type="email" autocomplete="email" placeholder="you@example.com" required />
        </div>
        <div class="field-group">
          <label class="field-label" for="authPassword">Password</label>
          <input id="authPassword" class="text-input" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="${isSignup ? 'At least 6 characters' : 'Your password'}" minlength="6" required />
        </div>
        <button class="btn btn-primary btn-block" id="emailSubmitBtn" type="submit" style="margin-top:6px;" ${state.cloud.busy ? 'disabled' : ''}>
          ${state.cloud.busy ? 'Please wait...' : (isSignup ? 'Create Account & Sync' : 'Sign In & Sync')}
        </button>
      </form>

      ${!isSignup ? `
        <div style="text-align:center;margin-top:10px;">
          <button class="link-btn" id="forgotPwBtn" type="button">Forgot password?</button>
        </div>
      ` : ''}
    </div>
  `;

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');

  modal.querySelector('#closeModalBtn').addEventListener('click', closeModal);
  modal.onclick = e => { if (e.target === modal) closeModal(); };

  modal.querySelector('#modalGoogleBtn').addEventListener('click', handleGoogleSignIn);

  modal.querySelectorAll('[data-auth-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.cloud.authError = '';
      state.cloud.authInfo = '';
      openAuthModal(btn.dataset.authMode);
    });
  });

  const forgotBtn = modal.querySelector('#forgotPwBtn');
  if (forgotBtn) {
    forgotBtn.addEventListener('click', async () => {
      const email = (modal.querySelector('#authEmail').value || '').trim();
      if (!email) {
        state.cloud.authError = 'Enter your email above first, then tap Forgot password.';
        openAuthModal('signin');
        return;
      }
      try {
        await fb.sendPasswordResetEmail(fb.auth, email);
        state.cloud.authError = '';
        state.cloud.authInfo = `Password reset link sent to ${email}.`;
        openAuthModal('signin');
      } catch (err) {
        state.cloud.authError = friendlyAuthError(err);
        openAuthModal('signin');
      }
    });
  }

  modal.querySelector('#emailAuthForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = (modal.querySelector('#authEmail').value || '').trim();
    const password = modal.querySelector('#authPassword').value || '';
    if (!email || !password || !fb) return;

    state.cloud.busy = true;
    state.cloud.authError = '';
    state.cloud.authInfo = '';
    openAuthModal(state.cloud.authMode);

    try {
      if (state.cloud.authMode === 'signup') {
        await fb.createUserWithEmailAndPassword(fb.auth, email, password);
        showToast('Account created & synced ✓');
      } else {
        await fb.signInWithEmailAndPassword(fb.auth, email, password);
        showToast('Signed in & synced ✓');
      }
      closeModal();
    } catch (err) {
      state.cloud.authError = friendlyAuthError(err);
      openAuthModal(state.cloud.authMode);
    } finally {
      state.cloud.busy = false;
    }
  });
}

function renderFormsBlock(word) {
  if (word.lang === 'ko') {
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

  if (word.pos === 'noun' && word.sv) {
    const sv = word.sv;
    const indLabel = sv.isPluralOnly ? word.word : `${sv.art} ${word.word}`;
    return `
      <div class="info-box">
        <div class="info-label">Swedish Noun Forms (${sv.isPluralOnly ? 'Plural-only' : `${sv.art}-word`})</div>
        <div class="conj-grid">
          <div class="conj-row">
            <div>
              <div class="conj-tag">${sv.isPluralOnly ? 'Indefinite Plural' : 'Indefinite Singular'}</div>
              <div class="conj-val">${escapeHtml(indLabel)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(indLabel)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">${sv.isPluralOnly ? 'Definite Plural' : 'Definite Singular'}</div>
              <div class="conj-val">${escapeHtml(sv.def)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(sv.def)}" type="button">🔊</button>
          </div>
          ${!sv.isPluralOnly && sv.pl !== '-' ? `
            <div class="conj-row">
              <div>
                <div class="conj-tag">Indefinite Plural</div>
                <div class="conj-val">${escapeHtml(sv.pl)}</div>
              </div>
              <button class="audio-btn" data-say="${escapeHtml(sv.pl)}" type="button">🔊</button>
            </div>
            <div class="conj-row">
              <div>
                <div class="conj-tag">Definite Plural</div>
                <div class="conj-val">${escapeHtml(sv.plDef)}</div>
              </div>
              <button class="audio-btn" data-say="${escapeHtml(sv.plDef)}" type="button">🔊</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  if (word.pos === 'verb' && word.sv) {
    const sv = word.sv;
    return `
      <div class="info-box">
        <div class="info-label">Swedish Verb Forms (${escapeHtml(sv.group)})</div>
        <div class="conj-grid">
          <div class="conj-row">
            <div>
              <div class="conj-tag">Infinitive (Infinitiv)</div>
              <div class="conj-val">att ${escapeHtml(word.word)}</div>
            </div>
            <button class="audio-btn" data-say="att ${escapeHtml(word.word)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Present (Presens)</div>
              <div class="conj-val">${escapeHtml(sv.pres)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(sv.pres)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Past (Preteritum)</div>
              <div class="conj-val">${escapeHtml(sv.past)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(sv.past)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Supine (Supinum)</div>
              <div class="conj-val">har ${escapeHtml(sv.sup)}</div>
            </div>
            <button class="audio-btn" data-say="har ${escapeHtml(sv.sup)}" type="button">🔊</button>
          </div>
          ${sv.imp && sv.imp !== '-' ? `
            <div class="conj-row">
              <div>
                <div class="conj-tag">Imperative (Imperativ)</div>
                <div class="conj-val">${escapeHtml(sv.imp)}</div>
              </div>
              <button class="audio-btn" data-say="${escapeHtml(sv.imp)}" type="button">🔊</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  if (word.pos === 'adj' && word.sv) {
    const sv = word.sv;
    return `
      <div class="info-box">
        <div class="info-label">Swedish Adjective Agreement</div>
        <div class="conj-grid">
          <div class="conj-row">
            <div>
              <div class="conj-tag">En-word (Common Singular)</div>
              <div class="conj-val">${escapeHtml(word.word)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(word.word)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Ett-word (Neuter Singular)</div>
              <div class="conj-val">${escapeHtml(sv.ett)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(sv.ett)}" type="button">🔊</button>
          </div>
          <div class="conj-row">
            <div>
              <div class="conj-tag">Plural & Definite</div>
              <div class="conj-val">${escapeHtml(sv.pl)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(sv.pl)}" type="button">🔊</button>
          </div>
        </div>
      </div>
    `;
  }

  return '';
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

      <div class="flash-ko">${escapeHtml(word.word)}</div>
      ${state.showRom && word.hint ? `<div class="flash-rom">${escapeHtml(word.hint)}</div>` : ''}
      <div class="flash-en">${escapeHtml(word.en)}</div>

      <div class="audio-bar">
        <button class="btn btn-soft btn-sm" data-say="${escapeHtml(word.word)}" type="button">🔊 Normal</button>
        <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(word.word)}" type="button">🐢 Slow</button>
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
            ${word.lang === 'ko' && state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(word.ex))}</div>` : ''}
            <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">${escapeHtml(word.exEn)}</div>
          </div>
          <button class="audio-btn" data-say="${escapeHtml(word.ex)}" type="button">🔊</button>
        </div>
      </div>

      ${renderFormsBlock(word)}
    </div>
  `;

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');

  modal.querySelector('#closeModalBtn').addEventListener('click', closeModal);
  modal.onclick = e => { if (e.target === modal) closeModal(); };

  modal.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => speakText(b.dataset.say, false)));
  modal.querySelectorAll('[data-say-slow]').forEach(b => b.addEventListener('click', () => speakText(b.dataset.saySlow, true)));
  modal.querySelector('#toggleMasteryBtn').addEventListener('click', () => {
    const b = curBucket();
    const m = { ...getMastery(word) };
    m.level = m.level >= 3 ? 0 : 3;
    b.mastery[word.id] = m;
    saveState();
    openWordDetailModal(word);
    render();
  });
}

function openImportModal() {
  const cfgLang = curLangCfg();
  const modal = document.getElementById('modalOverlay');
  modal.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-head">
        <h2 class="modal-title">Import ${cfgLang.name} Words</h2>
        <button class="close-btn" id="closeModalBtn" type="button">✕</button>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:var(--text-muted);line-height:1.45;">
        ${cfgLang.importHint}
      </p>
      <div style="font-size:12px;background:var(--surface-soft);padding:10px;border-radius:10px;font-family:monospace;">
        ${cfgLang.importExample}
      </div>
      <textarea id="importArea" class="textarea-box" placeholder="Word | English | noun/verb/adj"></textarea>
      <button class="btn btn-primary btn-block" id="runImportBtn" type="button">Add to ${cfgLang.name} Vault</button>
    </div>
  `;
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');

  modal.querySelector('#closeModalBtn').addEventListener('click', closeModal);
  modal.onclick = e => { if (e.target === modal) closeModal(); };

  modal.querySelector('#runImportBtn').addEventListener('click', () => {
    const lines = (modal.querySelector('#importArea').value || '').split(/\r?\n/);
    const b = curBucket();
    let added = 0;
    lines.forEach(line => {
      const parts = line.split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length < 2) return;
      const word = parts[0];
      const en = parts[1];
      let pos = (parts[2] || '').toLowerCase();
      if (pos.startsWith('v')) pos = 'verb';
      else if (pos.startsWith('a')) pos = 'adj';
      else if (pos.startsWith('n')) pos = 'noun';
      else pos = (state.lang === 'ko' && word.endsWith('다')) || en.toLowerCase().startsWith('to ') ? 'verb' : 'noun';
      if (!state.wordMap.has(`${pos}_${word}`)) {
        b.customWords.push({ word, en, pos });
        added++;
      }
    });
    if (added > 0) {
      saveState();
      const cached = vocabCache[state.lang];
      if (cached) rebuildWordLists(cached.nouns, cached.verbs, cached.adjs);
      render();
      showToast(`Added ${added} word${added > 1 ? 's' : ''}!`);
      closeModal();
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
    if (val && !seen.has(val)) {
      seen.add(val);
      picked.push(val);
      if (picked.length === count) break;
    }
  }
  return shuffle([targetVal, ...picked]);
}

function makeGrammarQuestion(word, pool) {
  if (word.lang === 'ko') {
    if (!word.conj) {
      return {
        kind: 'mcq',
        badge: 'Choose Korean',
        word,
        promptBig: word.en,
        promptSub: 'Select the matching Korean word',
        answer: word.word,
        options: makeDistractors(word, pool, x => x.word, 3),
        explain: `${word.word} (${word.rom}) = ${word.en}`,
        speakAfter: word.word
      };
    }
    const askFormal = Math.random() < 0.45;
    const askQuestionForm = askFormal && Math.random() < 0.5;
    const targetForm = askFormal ? (askQuestionForm ? word.conj.nikka : word.conj.nida) : word.conj.yo;
    const label = askFormal
      ? (askQuestionForm ? 'Formal Question (-(스)ㅂ니까?)' : 'Formal Polite (-(스)ㅂ니다)')
      : 'Polite Informal (-아/어요)';

    const stem = word.word.slice(0, -1);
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
    const extraPool = shuffle(state.allWords.filter(w => w.conj && w.word !== word.word));
    for (const e of extraPool) {
      if (wrongs.size >= 3) break;
      const cand = askFormal ? (askQuestionForm ? e.conj.nikka : e.conj.nida) : e.conj.yo;
      if (cand !== targetForm) wrongs.add(cand);
    }

    return {
      kind: 'mcq',
      badge: 'Conjugation Drill',
      word,
      promptBig: word.word,
      promptSub: `${word.en} → Choose ${label}`,
      answer: targetForm,
      options: shuffle([targetForm, ...Array.from(wrongs).slice(0, 3)]),
      explain: askFormal ? word.conj.nidaRule : word.conj.yoRule,
      speakAfter: targetForm
    };
  }

  if (word.pos === 'verb' && word.sv) {
    const sv = word.sv;
    const r = Math.random();
    const tense = r < 0.34 ? 'pres' : (r < 0.68 ? 'past' : 'sup');
    const target = tense === 'pres' ? sv.pres : (tense === 'past' ? sv.past : `har ${sv.sup}`);
    const label = tense === 'pres' ? 'Present tense (Presens)' : (tense === 'past' ? 'Past tense (Preteritum)' : 'Supine (har + Supinum)');
    const stem = word.word.endsWith('a') ? word.word.slice(0, -1) : word.word;
    const wrongs = new Set();
    if (tense === 'pres') {
      wrongs.add(stem + 'ar');
      wrongs.add(stem + 'er');
      wrongs.add(word.word + 'r');
      wrongs.add(sv.past);
    } else if (tense === 'past') {
      wrongs.add(stem + 'ade');
      wrongs.add(stem + 'de');
      wrongs.add(stem + 'te');
      wrongs.add(sv.pres);
    } else {
      wrongs.add(`har ${stem}at`);
      wrongs.add(`har ${stem}t`);
      wrongs.add(`har ${stem}it`);
      wrongs.add(`har ${sv.past}`);
    }
    wrongs.delete(target);
    for (const other of shuffle(state.verbs)) {
      if (wrongs.size >= 3) break;
      if (other.word === word.word || !other.sv) continue;
      const cand = tense === 'pres' ? other.sv.pres : (tense === 'past' ? other.sv.past : `har ${other.sv.sup}`);
      if (cand !== target) wrongs.add(cand);
    }
    return {
      kind: 'mcq',
      badge: 'Verb Conjugation',
      word,
      promptBig: `att ${word.word}`,
      promptSub: `${word.en} → Choose ${label}`,
      answer: target,
      options: shuffle([target, ...Array.from(wrongs).slice(0, 3)]),
      explain: `${word.sv.group}: ${sv.pres} / ${sv.past} / har ${sv.sup}`,
      speakAfter: target
    };
  }

  if (word.pos === 'noun' && word.sv && !word.sv.isPluralOnly) {
    const sv = word.sv;
    const askPlural = sv.pl !== '-' && Math.random() < 0.4;
    if (askPlural) {
      const target = sv.pl;
      const wrongs = new Set([word.word + 'ar', word.word + 'er', word.word + 'or', word.word + 'n', sv.def]);
      wrongs.delete(target);
      return {
        kind: 'mcq',
        badge: 'Noun Plural',
        word,
        promptBig: `${sv.art} ${word.word}`,
        promptSub: `${word.en} → Choose the indefinite plural`,
        answer: target,
        options: shuffle([target, ...Array.from(wrongs).slice(0, 3)]),
        explain: `${sv.art} ${word.word} → ${sv.def} → ${sv.pl} → ${sv.plDef}`,
        speakAfter: target
      };
    }
    const target = sv.def;
    const wrongs = new Set([word.word + 'en', word.word + 'et', word.word + 'n', word.word + 't', word.word + 'ar']);
    wrongs.delete(target);
    return {
      kind: 'mcq',
      badge: 'Definite Form',
      word,
      promptBig: `${sv.art} ${word.word}`,
      promptSub: `${word.en} → Choose the definite singular ("the ${word.en.split(',')[0].trim()}")`,
      answer: target,
      options: shuffle([target, ...Array.from(wrongs).slice(0, 3)]),
      explain: `${sv.art} ${word.word} → ${sv.def}`,
      speakAfter: target
    };
  }

  if (word.pos === 'adj' && word.sv && !(word.word === word.sv.ett && word.word === word.sv.pl)) {
    const sv = word.sv;
    const askEtt = Math.random() < 0.55;
    const target = askEtt ? sv.ett : sv.pl;
    const label = askEtt ? 'ett-word form (neuter singular)' : 'plural / definite form';
    const wrongs = new Set([word.word + 't', word.word + 'tt', word.word + 'a', word.word + 'e', word.word + 'na', word.word]);
    wrongs.delete(target);
    return {
      kind: 'mcq',
      badge: 'Adjective Agreement',
      word,
      promptBig: word.word,
      promptSub: `${word.en} → Choose the ${label}`,
      answer: target,
      options: shuffle([target, ...Array.from(wrongs).slice(0, 3)]),
      explain: `en ${word.word} · ett ${sv.ett} · plural ${sv.pl}`,
      speakAfter: target
    };
  }

  return {
    kind: 'mcq',
    badge: 'Choose Swedish',
    word,
    promptBig: word.en,
    promptSub: 'Select the matching Swedish word',
    answer: word.word,
    options: makeDistractors(word, pool, x => x.word, 3),
    explain: `${word.word} = ${word.en}`,
    speakAfter: word.word
  };
}

function makeFillBlankQuestion(word, pool) {
  const sentence = word.ex || '';
  const candidates = [];
  if (word.lang === 'ko') {
    if (word.conj) candidates.push(word.conj.yo);
    candidates.push(word.word);
  } else if (word.sv) {
    if (word.pos === 'verb') candidates.push(word.sv.pres, word.sv.past, word.sv.sup, word.word);
    else if (word.pos === 'noun') candidates.push(word.sv.def, word.sv.plDef, word.sv.pl, word.word);
    else candidates.push(word.sv.ett, word.sv.pl, word.word);
  } else {
    candidates.push(word.word);
  }

  let matchedForm = null;
  let blanked = sentence;
  for (const c of candidates) {
    if (!c || c === '-') continue;
    if (word.lang === 'ko') {
      if (sentence.includes(c)) {
        matchedForm = c;
        blanked = sentence.replace(c, '_____');
        break;
      }
    } else {
      const re = new RegExp(`(?<![A-Za-zÅÄÖåäö])${escapeRegex(c)}(?![A-Za-zÅÄÖåäö])`, 'i');
      const m = sentence.match(re);
      if (m) {
        matchedForm = m[0];
        blanked = sentence.replace(re, '_____');
        break;
      }
    }
  }

  if (!matchedForm) {
    return {
      kind: 'mcq',
      badge: `Choose ${curLangCfg().name}`,
      word,
      promptBig: word.en,
      promptSub: `Pick the matching ${curLangCfg().name} word`,
      answer: word.word,
      options: makeDistractors(word, pool, w => w.word, 3),
      explain: `${word.word} = ${word.en}`,
      speakAfter: word.word
    };
  }

  const answer = matchedForm;
  const isCap = word.lang === 'sv' && /^[A-ZÅÄÖ]/.test(answer);
  const fmt = s => (isCap && s ? s[0].toUpperCase() + s.slice(1) : s);

  const distractorKey = w => {
    if (word.lang === 'ko') return (w.conj && matchedForm === (word.conj && word.conj.yo)) ? w.conj.yo : w.word;
    if (w.pos === 'verb' && w.sv) return fmt(w.sv.pres);
    if (w.pos === 'noun' && w.sv) return fmt(matchedForm.toLowerCase() === (word.sv && word.sv.def) ? w.sv.def : w.word);
    if (w.pos === 'adj' && w.sv) {
      if (matchedForm.toLowerCase() === (word.sv && word.sv.ett)) return fmt(w.sv.ett);
      if (matchedForm.toLowerCase() === (word.sv && word.sv.pl)) return fmt(w.sv.pl);
    }
    return fmt(w.word);
  };

  const options = makeDistractors(word, pool, distractorKey, 3);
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
  if (tokens.length < 3 || tokens.length > 8) return null;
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
  const maxLen = word.lang === 'ko' ? 22 : 34;
  const useSentence = Math.random() < 0.35 && word.ex && word.ex.length <= maxLen;
  let phrase = word.word;
  if (useSentence) {
    phrase = word.ex;
  } else if (word.lang === 'ko' && word.conj) {
    phrase = word.conj.yo;
  } else if (word.lang === 'sv' && word.pos === 'noun' && word.sv && !word.sv.isPluralOnly) {
    phrase = `${word.sv.art} ${word.word}`;
  } else if (word.lang === 'sv' && word.pos === 'verb') {
    phrase = `att ${word.word}`;
  }
  const meaning = useSentence ? word.exEn : `${word.en}${word.lang === 'ko' && word.conj ? ` (${word.word})` : ''}`;
  return {
    kind: 'speak',
    badge: `Speak ${curLangCfg().name}`,
    word,
    phrase,
    rom: word.lang === 'ko' ? romanizeKo(phrase) : '',
    meaning,
    transcript: ''
  };
}

function startChapterLevel(chapter, levelNum) {
  const cfgLang = curLangCfg();
  const words = chapter.words;
  const completeKey = `${chapter.id}_l${levelNum}`;

  if (levelNum === 1) {
    openSession({
      title: `Ch ${chapter.num} · Level 1: ${cfgLang.lvl1Name}`,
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
      if ((w.conj || state.lang === 'sv') && idx % 3 === 0) {
        steps.push(makeGrammarQuestion(w, words));
      } else if (idx % 2 === 0) {
        steps.push({
          kind: 'listen',
          badge: 'Listen & Choose',
          word: w,
          audioText: w.word,
          answer: w.en,
          options: makeDistractors(w, words, x => x.en, 3),
          explain: `${w.word}${w.rom ? ` (${w.rom})` : ''} = ${w.en}`,
          speakAfter: w.word
        });
      } else {
        steps.push({
          kind: 'mcq',
          badge: 'Choose Word',
          word: w,
          promptBig: w.en,
          promptSub: `Select the matching ${cfgLang.name} word`,
          answer: w.word,
          options: makeDistractors(w, words, x => x.word, 3),
          explain: `${w.word}${w.rom ? ` (${w.rom})` : ''} = ${w.en}`,
          speakAfter: w.word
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
    if ((w.conj || state.lang === 'sv') && idx % 2 === 0) steps.push(makeGrammarQuestion(w, words));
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
    if (kind === 'conjugate') {
      steps.push(makeGrammarQuestion(w, pool));
    } else if (kind === 'listen') {
      steps.push({
        kind: 'listen',
        badge: 'Listening Sprint',
        word: w,
        audioText: w.word,
        answer: w.en,
        options: makeDistractors(w, pool, x => x.en, 3),
        explain: `${w.word}${w.rom ? ` (${w.rom})` : ''} = ${w.en}`,
        speakAfter: w.word
      });
    } else if (kind === 'sentence') {
      const b = idx % 2 === 0 ? makeSentenceBuilderQuestion(w) : null;
      steps.push(b || makeFillBlankQuestion(w, pool));
    } else if (kind === 'speak') {
      steps.push(makeSpeakQuestion(w));
    } else {
      const r = idx % 5;
      if (r === 0 && (w.conj || state.lang === 'sv')) steps.push(makeGrammarQuestion(w, pool));
      else if (r === 1) {
        steps.push({
          kind: 'listen',
          badge: 'Listen & Choose',
          word: w,
          audioText: w.word,
          answer: w.en,
          options: makeDistractors(w, pool, x => x.en, 3),
          explain: `${w.word}${w.rom ? ` (${w.rom})` : ''} = ${w.en}`,
          speakAfter: w.word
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
  const b = curBucket();
  if (!s) return;
  if (s.index + 1 >= s.steps.length) {
    if (s.completeKey) b.completedLevels[s.completeKey] = true;
    if (s.mode === 'boss') {
      s.steps.forEach(st => {
        if (st.word) {
          const m = { ...getMastery(st.word) };
          m.level = Math.max(m.level, 3);
          b.mastery[st.word.id] = m;
        }
      });
    }
    b.xp += 30;
    touchStreak();
    saveState();
    s.finished = true;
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

function selectOptionAnswer(optText) {
  const s = state.session;
  if (!s || s.answered) return;
  const step = s.steps[s.index];
  s.answered = true;
  s.selectedOption = optText;
  const ok = optText === step.answer;
  s.lastOk = ok;
  if (ok) s.correctCount += 1;
  s.lastFeedback = ok ? `Correct! ${step.explain}` : `Answer: ${step.answer} — ${step.explain}`;
  recordWordResult(step.word, ok, ok ? 2 : 1);
  if (step.speakAfter) speakText(step.speakAfter, false);
  renderSession();
}

function renderSession() {
  const s = state.session;
  if (!s) return;
  const step = s.steps[s.index];
  const pct = Math.round((s.index / s.steps.length) * 100);
  const overlay = document.getElementById('sessionOverlay');
  const cfgLang = curLangCfg();

  let bodyHtml = '';
  if (step.kind === 'study') {
    const w = step.word;
    const posCls = w.pos === 'noun' ? 'pos-noun' : w.pos === 'verb' ? 'pos-verb' : 'pos-adj';
    const posLabel = w.pos === 'noun' ? 'Noun' : w.pos === 'verb' ? 'Verb' : 'Adjective';
    bodyHtml = `
      <div class="flashcard">
        <span class="pos-tag ${posCls}">${posLabel}</span>
        <div class="flash-ko">${escapeHtml(w.word)}</div>
        ${state.showRom && w.hint ? `<div class="flash-rom">${escapeHtml(w.hint)}</div>` : ''}
        <div class="flash-en">${escapeHtml(w.en)}</div>
        <div class="audio-bar">
          <button class="btn btn-soft btn-sm" data-say="${escapeHtml(w.word)}" type="button">🔊 Listen</button>
          <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(w.word)}" type="button">🐢 Slow</button>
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
              ${w.lang === 'ko' && state.showRom ? `<div class="conj-sub">${escapeHtml(romanizeKo(w.ex))}</div>` : ''}
              <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">${escapeHtml(w.exEn)}</div>
            </div>
            <button class="audio-btn" data-say="${escapeHtml(w.ex)}" type="button">🔊</button>
          </div>
        </div>
        ${renderFormsBlock(w)}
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
        ${s.answered ? `<div style="margin-top:12px;font-size:22px;font-weight:900;">${escapeHtml(step.word.word)}</div>` : ''}
      </div>
      <div class="options-grid">
        ${step.options.map((opt, idx) => {
          let cls = 'option-btn';
          if (s.answered) {
            if (opt === step.answer) cls += ' correct';
            else if (opt === s.selectedOption) cls += ' wrong';
          }
          return `<button class="${cls}" data-opt="${escapeHtml(opt)}" type="button" ${s.answered ? 'disabled' : ''}><span>${escapeHtml(opt)}</span><span class="option-num">${idx + 1}</span></button>`;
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
        ${step.options.map((opt, idx) => {
          let cls = 'option-btn';
          if (s.answered) {
            if (opt === step.answer) cls += ' correct';
            else if (opt === s.selectedOption) cls += ' wrong';
          }
          return `<button class="${cls}" data-opt="${escapeHtml(opt)}" type="button" ${s.answered ? 'disabled' : ''}><span>${escapeHtml(opt)}</span><span class="option-num">${idx + 1}</span></button>`;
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
        <div class="quiz-sub">Tap the ${cfgLang.name} tiles in order to build the sentence</div>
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
        <button class="btn btn-primary btn-block" id="checkBuilderBtn" type="button" ${step.placed.length !== step.targetTokens.length ? 'disabled' : ''}>Check Sentence</button>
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
        ${state.showRom && step.rom ? `<div class="flash-rom">${escapeHtml(step.rom)}</div>` : ''}
        <div class="quiz-sub">${escapeHtml(step.meaning)}</div>
        <div style="margin-top:12px;display:flex;justify-content:center;gap:8px;">
          <button class="btn btn-soft btn-sm" data-say="${escapeHtml(step.phrase)}" type="button">🔊 Hear Model</button>
          <button class="btn btn-outline btn-sm" data-say-slow="${escapeHtml(step.phrase)}" type="button">🐢 Slow</button>
        </div>
        <button class="mic-btn ${s.listening ? 'listening' : ''}" id="micBtn" type="button" aria-label="Speak">🎙️</button>
        <div style="font-size:13px;color:var(--text-muted);font-weight:600;">
          ${s.listening ? `Listening in ${cfgLang.name}...` : (step.transcript ? `Heard: "${escapeHtml(step.transcript)}"` : (hasSpeech ? 'Tap the mic and say the phrase aloud' : 'Tap below after speaking aloud'))}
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
  overlay.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => speakText(b.dataset.say, false)));
  overlay.querySelectorAll('[data-say-slow]').forEach(b => b.addEventListener('click', () => speakText(b.dataset.saySlow, true)));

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
      setTimeout(() => speakText(step.audioText, false), 180);
    }
    overlay.querySelectorAll('[data-opt]').forEach(btn => {
      btn.addEventListener('click', () => selectOptionAnswer(btn.dataset.opt));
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
        speakText(step.fullSentence, false);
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

function normalizeSpeech(s) {
  if (state.lang === 'ko') return String(s || '').replace(/[^가-힣]/g, '');
  return String(s || '').toLowerCase().replace(/[^a-zåäö0-9]/g, '');
}

function startVoiceRecognition(step) {
  const s = state.session;
  const cfgLang = curLangCfg();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast('Mic recognition unavailable here — use "I Said It ✓"');
    speakText(step.phrase, false);
    return;
  }
  try {
    if (state.recognition) state.recognition.abort();
    const rec = new SR();
    rec.lang = cfgLang.speechLang;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    state.recognition = rec;
    s.listening = true;
    renderSession();

    rec.onresult = e => {
      s.listening = false;
      const alts = Array.from(e.results[0]).map(r => r.transcript);
      step.transcript = alts[0] || '';
      const target = normalizeSpeech(step.phrase);
      const matched = alts.some(a => {
        const n = normalizeSpeech(a);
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

function handleKeyboardShortcuts(e) {
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const modalOpen = !document.getElementById('modalOverlay').classList.contains('hidden');
  if (e.key === 'Escape') {
    if (modalOpen) closeModal();
    else if (state.session) closeSession();
    return;
  }

  if (modalOpen || !state.session) return;
  const s = state.session;
  if (s.finished) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      closeSession();
    }
    return;
  }

  const step = s.steps[s.index];
  if (!step) return;

  if ((e.key === 'r' || e.key === 'R')) {
    const phrase = step.audioText || step.phrase || (step.word && step.word.word);
    if (phrase) speakText(phrase, false);
    return;
  }

  if ((step.kind === 'listen' || step.kind === 'mcq') && !s.answered) {
    const n = Number(e.key);
    if (n >= 1 && n <= step.options.length) {
      e.preventDefault();
      selectOptionAnswer(step.options[n - 1]);
    }
    return;
  }

  if (e.key === 'Enter' || e.key === ' ') {
    if (step.kind === 'study') {
      e.preventDefault();
      recordWordResult(step.word, true, 1);
      s.correctCount += 1;
      advanceSession();
    } else if (s.answered) {
      e.preventDefault();
      advanceSession();
    }
  }
}

async function loadLanguageData(code) {
  const cfg = LANGS[code];
  if (!vocabCache[code]) {
    const [nRes, vRes, aRes] = await Promise.all([
      fetch(cfg.files.nouns, { cache: 'no-cache' }),
      fetch(cfg.files.verbs, { cache: 'no-cache' }),
      fetch(cfg.files.adjs, { cache: 'no-cache' })
    ]);
    if (!nRes.ok || !vRes.ok || !aRes.ok) {
      throw new Error(`Could not fetch ${cfg.name} vocabulary files`);
    }
    const [nouns, verbs, adjs] = await Promise.all([nRes.json(), vRes.json(), aRes.json()]);
    vocabCache[code] = { nouns, verbs, adjs };
  }
  const data = vocabCache[code];
  rebuildWordLists(data.nouns, data.verbs, data.adjs);
}

async function switchLanguage(nextLang) {
  state.lang = nextLang;
  state.vaultFilter = 'all';
  state.vaultSearch = '';
  state.vaultLimit = 60;
  saveState();

  const main = document.getElementById('mainContent');
  main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading ${LANGS[nextLang].name} (1,000 words)...</p></div>`;
  updateTopbar();

  try {
    await loadLanguageData(nextLang);
    render();
    showToast(`Switched to ${LANGS[nextLang].flag} ${LANGS[nextLang].name}`);
  } catch (err) {
    main.innerHTML = `
      <div class="card" style="text-align:center;padding:28px;">
        <h2 style="margin:0 0 8px;">Could Not Load ${LANGS[nextLang].name} Files</h2>
        <p style="color:var(--text-muted);font-size:14px;line-height:1.5;">
          Make sure <strong>sv-nouns.json</strong>, <strong>sv-verbs.json</strong>, and <strong>sv-adjectives.json</strong> are uploaded inside your <strong>vocab/</strong> folder on GitHub Pages.
        </p>
        <button class="btn btn-primary" id="backToKoBtn" type="button">Switch Back to Korean</button>
      </div>
    `;
    const btn = main.querySelector('#backToKoBtn');
    if (btn) btn.addEventListener('click', () => switchLanguage('ko'));
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function boot() {
  loadState();
  initVoices();
  registerServiceWorker();

  document.getElementById('romToggleBtn').addEventListener('click', () => {
    state.showRom = !state.showRom;
    saveState();
    render();
    if (state.session) renderSession();
  });

  document.getElementById('accountTopBtn').addEventListener('click', () => {
    if (state.cloud.user) {
      state.tab = 'profile';
      render();
      window.scrollTo(0, 0);
    } else {
      openAuthModal('signin');
    }
  });

  document.querySelectorAll('.nav-item, .side-item').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      render();
      window.scrollTo(0, 0);
    });
  });

  document.addEventListener('keydown', handleKeyboardShortcuts);

  try {
    await loadLanguageData(state.lang);
    render();
  } catch (err) {
    document.getElementById('mainContent').innerHTML = `
      <div class="card" style="text-align:center;padding:28px;">
        <h2 style="margin:0 0 8px;">Could Not Load Vocabulary Files</h2>
        <p style="color:var(--text-muted);font-size:14px;line-height:1.5;">
          Make sure the <strong>vocab/</strong> folder (Korean and Swedish JSON files) is uploaded next to <strong>index.html</strong> on GitHub Pages.
        </p>
      </div>
    `;
  }

  initCloudSync();
}

document.addEventListener('DOMContentLoaded', boot);
