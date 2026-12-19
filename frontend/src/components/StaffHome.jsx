import { useEffect, useState } from 'react';
import { api } from '../api';
import { getShellCopy } from '../appPreferences';
import NavigationIcon from '../appShell/NavigationIcon';
import { nextClasses } from './studentHomeData';
import './StaffHome.css';
import { withRussian } from '../i18n';
import { RU_STAFF_HOME } from '../i18n/ruOverrides';

const COPY = {
  English: {
    teacher: 'Teaching workspace', admin: 'Administration', next: 'Next classes',
    security: 'Security overview', openSecurity: 'Open security center', refresh: 'Refresh overview',
    loading: 'Loading overview...', failed: 'Could not load the overview.',
    empty: 'No upcoming classes in your timetable.', room: 'Room', checked: 'Checked',
    warnings: minutes => `Warnings in the last ${minutes} minutes`,
    teacherActions: { attendance: 'Mark attendance', grades: 'Enter grades', courses: 'My courses' },
    adminActions: { userManagement: 'Manage users' }
  },
  Kyrgyz: {
    teacher: 'Окутуучунун кабинети', admin: 'Башкаруу', next: 'Жакынкы сабактар',
    security: 'Коопсуздук абалы', openSecurity: 'Коопсуздук борборун ачуу', refresh: 'Жаңыртуу',
    loading: 'Маалымат жүктөлүүдө...', failed: 'Маалыматты жүктөө мүмкүн болгон жок.',
    empty: 'Жадыбалда жакынкы сабактар жок.', room: 'Аудитория', checked: 'Текшерилди',
    warnings: minutes => `Акыркы ${minutes} мүнөттөгү эскертүүлөр`,
    teacherActions: { attendance: 'Катышууну белгилөө', grades: 'Бааларды коюу', courses: 'Менин курстарым' },
    adminActions: { userManagement: 'Колдонуучуларды башкаруу' }
  }
};
withRussian(COPY, RU_STAFF_HOME);

export default function StaffHome({ user, isAdmin, onNavigate, language, locale }) {
  const copy = COPY[language] || COPY.English;
  const labels = getShellCopy(language).nav;
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const actions = isAdmin ? ['userManagement', 'security', 'courses', 'messages'] : ['attendance', 'grades', 'courses', 'schedule'];
  const actionLabels = isAdmin ? copy.adminActions : copy.teacherActions;

  useEffect(() => {
    if (isAdmin) return undefined;
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, [isAdmin]);

  useEffect(() => {
    const controller = new AbortController();
    const request = isAdmin ? api.getSecurityAudit({ limit: 1 }, controller.signal) : api.getSchedule();
    request.then(data => {
      if (!Array.isArray(data?.[isAdmin ? 'alerts' : 'schedule'])) throw new Error('Invalid overview');
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [isAdmin, attempt]);

  const refresh = () => { setResult(null); setFailed(false); setAttempt(value => value + 1); };
  const classes = isAdmin ? null : nextClasses(result?.schedule || [], now);
  const title = isAdmin ? copy.admin : copy.teacher;
  const dateLabel = date => date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });

  return <>
    <header className="study-home-heading">
      <div><p className="study-home-eyebrow">{user.name || user.email}</p><h1>{title}</h1></div>
      <time dateTime={now.toISOString()}>{dateLabel(now)}</time>
    </header>
    <nav className="study-home-shortcuts" aria-label={title}>
      {actions.map(page => <button type="button" key={page} onClick={() => onNavigate(page)}>
        <span className="staff-shortcut-icon"><NavigationIcon name={page} /></span>
        <span>{actionLabels[page] || labels[page]}</span>
      </button>)}
    </nav>
    <section className="study-home-panel staff-overview" aria-labelledby="staff-overview-title">
      <div className="study-home-section-heading">
        <h2 id="staff-overview-title">{isAdmin ? copy.security : copy.next}</h2>
        <button type="button" onClick={refresh} disabled={!result && !failed}>{copy.refresh}</button>
      </div>
      {failed ? <p role="alert" className="study-home-problem">{copy.failed}</p>
        : !result ? <p role="status" className="study-home-empty">{copy.loading}</p>
          : isAdmin ? <div className="staff-alert-summary">
            <strong className={result.alerts.length ? 'staff-alert-count has-warnings' : 'staff-alert-count'}>{result.alerts.length}{result.alertsHasMore ? '+' : ''}</strong>
            <div><p>{copy.warnings(result.windowMinutes)}</p>
              <small>{copy.checked}: {new Date(result.evaluatedAt).toLocaleString(locale)}</small></div>
          </div> : classes.items.length ? <>
            <p className="study-home-day">{dateLabel(classes.date)}</p>
            <ul className="study-home-list">{classes.items.slice(0, 6).map(item => <li key={item.id} className="study-home-class">
              <time>{item.time_slot}</time><div><h3>{item.subject}</h3>
                <p>{[item.group_name, item.room && `${copy.room} ${item.room}`].filter(Boolean).join(' · ')}</p></div>
            </li>)}</ul>
          </> : <p className="study-home-empty">{copy.empty}</p>}
      {isAdmin && <button type="button" className="btn-secondary staff-security-link" onClick={() => onNavigate('security')}>{copy.openSecurity}</button>}
    </section>
  </>;
}
