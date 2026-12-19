// Small helpers for the two interface languages: English and Kyrgyz.

// Picks the phrase for the active language: tr(language, 'Кыргызча', 'English').
export const tr = (language, kyrgyz, english) => (language === 'Kyrgyz' ? kyrgyz : english);

// Same as tr, for functions and templates written English-first: pick(language, english, kyrgyz).
export const pick = (language, english, kyrgyz) => (language === 'Kyrgyz' ? kyrgyz : english);

const KYRGYZ_WEEKDAYS = {
  Monday: 'Дүйшөмбү',
  Tuesday: 'Шейшемби',
  Wednesday: 'Шаршемби',
  Thursday: 'Бейшемби',
  Friday: 'Жума',
  Saturday: 'Ишемби',
  Sunday: 'Жекшемби'
};

// Translates an English weekday name stored in the schedule ("Monday") for display.
export const weekdayLabel = (day, language) => (language === 'Kyrgyz' && KYRGYZ_WEEKDAYS[day]) || day;
