const paths = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  courses: 'M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14',
  schedule: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h2 M14 14h2',
  exams: 'M7 4h10v3H7z M7 5H4v16h16V5h-3 M8 12h8 M8 16h5',
  grades: 'M4 20h16 M7 16v-4 M12 16V8 M17 16V4',
  assignments: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5',
  attendance: 'M9 11l3 3 7-8 M20 12v8H4V4h11',
  messages: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  profile: 'M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M4 21v-2a8 8 0 0 1 16 0v2',
  security: 'M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z M8 12l3 3 5-6',
  userManagement: 'M5 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M2 21v-3a6 6 0 0 1 12 0v3 M16 5a3 3 0 0 1 0 6 M17 15a5 5 0 0 1 5 5',
  integrations: 'M9 7H6a5 5 0 0 0 0 10h3 M15 7h3a5 5 0 0 1 0 10h-3 M8 12h8'
};

export default function NavigationIcon({ name }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
