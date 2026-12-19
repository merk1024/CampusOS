import { RU_PHRASES } from './ruPhrases';

// Keys whose string values are identifiers (filter values, page ids, icons), never display text.
const STRUCTURAL_KEYS = new Set(['value', 'key', 'id', 'icon', 'href', 'page', 'tone', 'accent']);

export const ru = (english) => (typeof english === 'string' && RU_PHRASES[english]) || english;

// Picks the phrase for the active language. Russian is looked up by the English text.
export const tr = (language, kyrgyz, english) => {
  if (language === 'Kyrgyz') return kyrgyz;
  if (language === 'Russian') return ru(english);
  return english;
};

// Russian plural forms: plural(5, 'тема', 'темы', 'тем') -> 'тем'.
export const plural = (count, one, few, many) => {
  const n = Math.abs(Number(count)) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
};

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Builds a Russian copy block from the English one: strings go through RU_PHRASES,
// functions and anything else are kept unless `overrides` supplies a Russian version.
export const russify = (english, overrides = {}) => {
  if (typeof english === 'string') return ru(english);
  if (Array.isArray(english)) {
    return english.map((item, index) => russify(item, Array.isArray(overrides) ? overrides[index] : undefined));
  }
  if (!isPlainObject(english)) return english;

  const result = {};
  const keys = new Set([...Object.keys(english), ...Object.keys(overrides || {})]);
  for (const key of keys) {
    const override = overrides?.[key];
    const source = english[key];
    if (override !== undefined && !(isPlainObject(override) && isPlainObject(source))) {
      result[key] = override;
    } else if (STRUCTURAL_KEYS.has(key) && typeof source === 'string') {
      result[key] = source;
    } else {
      result[key] = russify(source, override || {});
    }
  }
  return result;
};

// Adds a `Russian` entry next to `English`/`Kyrgyz` in a copy table and returns the table.
export const withRussian = (copy, overrides = {}) => {
  if (!copy.Russian) copy.Russian = russify(copy.English, overrides);
  return copy;
};

// Picks between explicit English, Kyrgyz and Russian variants (used for functions and templates).
export const pick = (language, english, kyrgyz, russian = english) => {
  if (language === 'Kyrgyz') return kyrgyz;
  if (language === 'Russian') return russian;
  return english;
};

const WEEKDAYS = {
  Monday: ['Дүйшөмбү', 'Понедельник'],
  Tuesday: ['Шейшемби', 'Вторник'],
  Wednesday: ['Шаршемби', 'Среда'],
  Thursday: ['Бейшемби', 'Четверг'],
  Friday: ['Жума', 'Пятница'],
  Saturday: ['Ишемби', 'Суббота'],
  Sunday: ['Жекшемби', 'Воскресенье']
};

// Translates an English weekday name stored in the schedule ("Monday") for display.
export const weekdayLabel = (day, language) => {
  const names = WEEKDAYS[day];
  if (!names) return day;
  return pick(language, day, names[0], names[1]);
};
