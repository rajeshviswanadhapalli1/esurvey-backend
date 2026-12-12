const ApiError = require('./ApiError');

const LANGUAGES = {
  en: { code: 'en', name: 'English', script: 'Latin' },
  hi: { code: 'hi', name: 'Hindi', script: 'Devanagari' },
  te: { code: 'te', name: 'Telugu', script: 'Telugu' },
};

const EXTRA = /[\s\d.,?!'"“”‘’:;\-–—()[\]/&%@#₹+*]/u;

function letterPattern(code) {
  const language = LANGUAGES[code] || LANGUAGES.en;
  return new RegExp(`\\p{Script=${language.script}}`, 'u');
}

function matchesLanguage(value, code) {
  const letter = letterPattern(code);
  let sawLetter = false;
  for (const char of String(value || '')) {
    if (letter.test(char)) {
      sawLetter = true;
      continue;
    }
    if (EXTRA.test(char)) continue;
    return false;
  }
  return String(value || '').trim() === '' || sawLetter;
}

function languageName(code) {
  return (LANGUAGES[code] || LANGUAGES.en).name;
}

function assertLanguageText(value, code, label) {
  if (!value) return;
  if (!matchesLanguage(value, code)) {
    throw new ApiError(422, `${label} must be written in ${languageName(code)} only.`, 'LANGUAGE_MISMATCH');
  }
}

module.exports = {
  LANGUAGES,
  matchesLanguage,
  languageName,
  assertLanguageText,
};
