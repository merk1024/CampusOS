import { useEffect, useState } from 'react';
import { api } from '../api';
import { nextClasses, upcomingDeadlines } from './studentHomeData';
import './StudentHome.css';
import { withRussian } from '../i18n';

const translations = {
  English: {
    welcome: 'Your study day', hello: 'Hello', schedule: 'Schedule', grades: 'Grades',
    assignments: 'Assignments', exams: 'Exams', next: 'Next classes', deadlines: 'Coming up',
    all: 'View all', emptyClasses: 'No upcoming classes in your weekly schedule.',
    emptyDates: 'No upcoming deadlines or exams.', loading: 'Loading your study day...',
    error: 'Could not load this section.', retry: 'Try again', room: 'Room',
    assignment: 'Assignment', exam: 'Exam', today: 'Today', tomorrow: 'Tomorrow'
  },
  Kyrgyz: {
    welcome: 'Окуу күнүңүз', hello: 'Салам', schedule: 'Жадыбал', grades: 'Баалар',
    assignments: 'Тапшырмалар', exams: 'Экзамендер', next: 'Жакынкы сабактар', deadlines: 'Алдыда',
    all: 'Баарын көрүү', emptyClasses: 'Апталык жадыбалда жакынкы сабактар жок.',
    emptyDates: 'Жакынкы мөөнөттөр же экзамендер жок.', loading: 'Маалымат жүктөлүүдө...',
    error: 'Бул бөлүмдү жүктөө мүмкүн болгон жок.', retry: 'Кайра аракет', room: 'Аудитория',
    assignment: 'Тапшырма', exam: 'Экзамен', today: 'Бүгүн', tomorrow: 'Эртең'
  }
};
withRussian(translations);

export default function StudentHome({ user, onNavigate, language = 'English', locale = 'en-GB' }) {
  const copy = translations[language] || translations.English;
  const [data, setData] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    for (const [key, load] of [
      ['schedule', () => api.getSchedule()],
      ['assignments', () => api.getAssignments()],
      ['exams', () => api.getExams()]
    ]) {
      load().then(response => {
        if (active) setData(current => ({ ...current, [key]: { items: response[key] || [] } }));
      }).catch(() => {
        if (active) setData(current => ({ ...current, [key]: { error: true } }));
      });
    }
    return () => { active = false; };
  }, [attempt, user.id]);

  const classes = nextClasses(data.schedule?.items || [], now);
  const deadlines = upcomingDeadlines(data.assignments?.items || [], data.exams?.items || [], now);
  const formatDate = date => date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const classDay = classes.date && Math.round((Date.UTC(classes.date.getFullYear(), classes.date.getMonth(), classes.date.getDate())
    - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const retry = () => { setData({}); setAttempt(value => value + 1); };
  const problem = <div className="study-home-problem" role="alert"><p>{copy.error}</p>
    <button type="button" onClick={retry}>{copy.retry}</button></div>;

  return (
    <div className="study-home">
      <header className="study-home-heading">
        <div><p className="study-home-eyebrow">{copy.welcome}</p>
          <h1>{copy.hello}, {user.name?.trim().split(/\s+/)[0] || user.student_id || user.email}</h1></div>
        <time dateTime={now.toISOString()}>{formatDate(now)}</time>
      </header>

      <nav className="study-home-shortcuts" aria-label={copy.welcome}>
        {['schedule', 'assignments', 'exams', 'grades'].map((page, index) => (
          <button type="button" key={page} onClick={() => onNavigate(page)}>
            <span className="study-home-shortcut-number" aria-hidden="true">0{index + 1}</span>
            <span>{copy[page]}</span><span aria-hidden="true">↗</span>
          </button>
        ))}
      </nav>

      <div className="study-home-columns">
        <section className="study-home-panel" aria-labelledby="study-classes">
          <div className="study-home-section-heading"><h2 id="study-classes">{copy.next}</h2>
            <button type="button" onClick={() => onNavigate('schedule')}>{copy.all}</button></div>
          {!data.schedule ? <p role="status" className="study-home-empty">{copy.loading}</p>
            : data.schedule.error ? problem : !classes.items.length ? <p className="study-home-empty">{copy.emptyClasses}</p>
              : <><p className="study-home-day">{classDay === 0 ? copy.today : classDay === 1 ? copy.tomorrow : formatDate(classes.date)}</p>
                <ul className="study-home-list">{classes.items.slice(0, 6).map(item => (
                  <li key={item.id} className="study-home-class">
                    <time>{item.time_slot}</time><div><h3>{item.subject}</h3>
                      <p>{[item.teacher, item.room && `${copy.room} ${item.room}`].filter(Boolean).join(' · ')}</p></div>
                  </li>
                ))}</ul></>}
        </section>

        <section className="study-home-panel" aria-labelledby="study-deadlines">
          <div className="study-home-section-heading"><h2 id="study-deadlines">{copy.deadlines}</h2></div>
          {(!data.assignments || !data.exams) && <p role="status" className="study-home-empty">{copy.loading}</p>}
          {(data.assignments?.error || data.exams?.error) && problem}
          {data.assignments?.items && data.exams?.items && !deadlines.length && <p className="study-home-empty">{copy.emptyDates}</p>}
          <ul className="study-home-list">{deadlines.slice(0, 5).map(item => (
            <li key={item.id}><button className="study-home-deadline" type="button" onClick={() => onNavigate(item.page)}>
              <span className={`study-home-tag ${item.page}`}>{item.page === 'exams' ? copy.exam : copy.assignment}</span>
              <strong>{item.title}</strong><time dateTime={item.date.toISOString()}>
                {item.date.toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </time></button></li>
          ))}</ul>
        </section>
      </div>
    </div>
  );
}
