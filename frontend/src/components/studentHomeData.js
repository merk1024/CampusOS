const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function nextClasses(rows, now = new Date()) {
  for (let offset = 0; offset < 8; offset += 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const items = rows.filter(row => {
      if (row.day !== days[date.getDay()]) return false;
      const parts = (row.time_slot || '').split('-');
      if (parts.length > 2 || parts.some(part => !/^\d{2}:\d{2}$/.test(part))) return false;
      const times = parts.map(part => part.split(':').map(Number));
      if (times.some(([hour, minute]) => hour > 23 || minute > 59)) return false;
      const [hour, minute] = times[times.length - 1];
      const end = hour * 60 + minute;
      return offset > 0 || end > now.getHours() * 60 + now.getMinutes();
    }).sort((a, b) => a.time_slot.localeCompare(b.time_slot));
    if (items.length) return { date, items };
  }
  return { date: null, items: [] };
}

export function upcomingDeadlines(assignments, exams, now = new Date()) {
  return [
    ...assignments.map(item => ({ id: `assignment-${item.id}`, title: item.title,
      date: new Date(item.due_date || NaN), page: 'assignments' })),
    ...exams.map(item => ({ id: `exam-${item.id}`, title: item.subject,
      date: new Date(item.exam_date ? `${item.exam_date.slice(0, 10)}T${item.exam_time || '23:59'}` : NaN), page: 'exams' }))
  ].filter(item => Number.isFinite(item.date.getTime()) && item.date >= now)
    .sort((a, b) => a.date - b.date);
}
