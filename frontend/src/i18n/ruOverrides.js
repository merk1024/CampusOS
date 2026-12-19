import { plural } from './index';

// Russian versions of copy entries that are functions (counts, names, plurals).
// Plain strings are translated through ruPhrases.js.
const records = (n) => `${n} ${plural(n, 'запись', 'записи', 'записей')}`;
const students = (n) => `${n} ${plural(n, 'студент', 'студента', 'студентов')}`;
const slots = (n) => `${n} ${plural(n, 'слот', 'слота', 'слотов')}`;

export const RU_ATTENDANCE = {
  analytics: {
    activeDays: (count) => `${count} ${plural(count, 'активный день', 'активных дня', 'активных дней')}`,
    recordsAbsent: (total, absent) => `${records(total)} | отсутствовали: ${absent}`,
    courseRecords: (group, total) => `${group} | ${records(total)}`,
    absentOnly: (absent) => `отсутствовали: ${absent}`,
    studentAlerts: (count) => `${count} ${plural(count, 'предупреждение', 'предупреждения', 'предупреждений')} по студентам`,
    studentsTracked: (count) => `${students(count)} в обзоре`,
    absentLate: (absent, late) => `отсутствовали: ${absent} | опоздали: ${late}`
  },
  teacher: {
    found: (count) => `Найдено: ${count}`,
    marked: (count) => `Отмечено: ${count}`,
    visibleStudents: (count) => `Видно: ${students(count)}`,
    showingStudents: (visible, total) => `Показано ${visible} из ${total}`,
    saveHint: (saved, total, visible) => `Сохранено: ${saved} из ${total} | Видно сейчас: ${visible}`,
    savedStudent: (name, status) => `${name}: ${status}.`,
    saveSuccess: (count) => `Посещаемость сохранена: ${students(count)}.`
  },
  studentView: {
    markedBy: (name) => `Отметил(а): ${name}`
  }
};

export const RU_GRADES = {
  table: { showing: (visible, total) => `Показано ${visible} из ${total} оценок` },
  viewingHistory: (label) => `История оценок: ${label}.`
};

export const RU_DASHBOARD = {
  greeting: (name) => `С возвращением, ${name}!`,
  accountMetaStudent: (studentId) => `ID студента: ${studentId}`,
  accountMetaLogin: (email) => `Вход: ${email}`
};

export const RU_USER_MANAGEMENT = {
  directoryMeta: (filtered, total) => `Показано ${filtered} из ${total} аккаунтов`
};

export const RU_COURSES = {
  cardDescription: (name) => `Карточка курса «${name}».`,
  main: {
    showingCards: (visible, total) => `Показано ${visible} из ${total} карточек`,
    all: (count) => `Все (${count})`,
    mine: (count) => `Мои (${count})`
  },
  admin: { selected: (count) => `Выбрано: ${count}` },
  card: {
    topics: (count) => `${count} ${plural(count, 'тема', 'темы', 'тем')}`,
    materials: (count) => `${count} ${plural(count, 'материал', 'материала', 'материалов')}`
  }
};

export const RU_ASSIGNMENTS = {
  statuses: { upcoming: (days) => `Через ${days} ${plural(days, 'день', 'дня', 'дней')}` }
};

export const RU_SCHEDULE = {
  updatedSlots: (count) => `Изменено выбранных слотов: ${count}.`,
  deletedSlots: (count) => `Удалено выбранных слотов: ${count}.`,
  deleteSlotsConfirm: (count) => `Удалить выбранные слоты (${count})? Это действие нельзя отменить.`,
  personalIntro: (group, subgroup) => `Личное расписание для ${group || 'вашей группы'}${subgroup ? ` / ${subgroup}` : ''}. Занятия курсов появляются автоматически после записи, плюс ваши личные занятия.`,
  classWord: (count) => plural(count, 'занятие', 'занятия', 'занятий'),
  more: (count) => `ещё ${count}`,
  createFor: (count) => `Создать: ${slots(count)}`,
  updateSlots: (count) => `Обновить: ${slots(count)}`
};

export const RU_STAFF_HOME = {
  warnings: (minutes) => `Предупреждения за последние ${minutes} мин`
};
