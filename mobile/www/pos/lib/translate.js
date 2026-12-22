// Puts the phone screens in the phone's language. Screens are written in
// English; after each redraw, text that exactly matches a known phrase is
// swapped. Names people typed (dishes, tables, customers, staff) are left alone.
import dictionaries from './translations.js';

const OWN_WORDS = '.dish b, .row .grow b, .tbl b, .chip[data-cat]:not([data-cat="all"]):not([data-cat="popular"]), header h1, #who, option, input, textarea';
const ATTRIBUTES = ['placeholder', 'aria-label'];

/** The dictionary of the language chosen by startTranslating, if any. */
let active = null;

/**
 * One catalogue phrase with its {placeholders} filled. The English phrase is
 * the key, so an unknown key or an English phone shows the English text.
 */
export function tr(key, params) {
  let text = (active && active[key]) || key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}

export function translateText(words, value) {
  const trimmed = value.trim();
  if (!trimmed) return value;
  // A button such as "Charge 120.00 INR": translate the word, keep the amount.
  const [, word = trimmed, amount = ''] = trimmed.match(/^(\D+?)(\s+\p{Sc}?\d.*)$/u) || [];
  return Object.hasOwn(words, word) ? value.replace(trimmed, () => words[word] + amount) : value;
}

export function startTranslating(languages = navigator.languages) {
  const lang = (languages || []).map((l) => l.split('-')[0].toLowerCase()).find((l) => l === 'en' || dictionaries[l]);
  if (!lang || lang === 'en') return;
  const words = dictionaries[lang];
  active = words;
  document.documentElement.lang = lang;
  const apply = (root) => {
    if (root.nodeType === Node.TEXT_NODE) {
      if (root.parentElement?.closest(OWN_WORDS)) return;
      const next = translateText(words, root.nodeValue);
      if (next !== root.nodeValue) root.nodeValue = next;
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    for (const name of ATTRIBUTES) {
      const value = root.getAttribute(name);
      if (value) {
        const next = translateText(words, value);
        if (next !== value) root.setAttribute(name, next);
      }
    }
    for (const child of root.childNodes) apply(child);
  };
  apply(document.body);
  new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) apply(node);
  }).observe(document.body, { childList: true, subtree: true });
}
