import { hasAdminAccess } from '../roles';
import { useEffect, useEffectEvent, useRef } from 'react';
import useMediaQuery from '../hooks/useMediaQuery';
import NavigationIcon from './NavigationIcon';

function Sidebar({ activePage, setActivePage, isOpen, onClose, user, labels, language }) {
  const panel = useRef(null);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const closeMenu = useEffectEvent(() => onClose());
  const copy = language === 'Kyrgyz'
    ? { learning: 'Окуу', account: 'Жеке кабинет', admin: 'Башкаруу', close: 'Менюну жабуу', navigation: 'Навигация' }
    : language === 'Russian'
      ? { learning: 'Учёба', account: 'Личный кабинет', admin: 'Администрирование', close: 'Закрыть меню', navigation: 'Навигация' }
      : { learning: 'Learning', account: 'Account', admin: 'Administration', close: 'Close navigation', navigation: 'Navigation' };

  useEffect(() => {
    if (!isOpen || !isMobile) return undefined;
    const trigger = document.querySelector('[aria-controls="campusos-navigation"]');
    panel.current?.querySelector('button')?.focus();
    const handleKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
      if (event.key !== 'Tab') return;
      const buttons = panel.current?.querySelectorAll('button');
      const first = buttons?.[0];
      const last = buttons?.[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); trigger?.focus(); };
  }, [isOpen, isMobile]);
  const menuItems = [
    { id: 'dashboard', label: labels.dashboard, icon: 'DB' },
    { id: 'courses', label: labels.courses, icon: 'CRS' },
    { id: 'schedule', label: labels.schedule, icon: 'SCH' },
    { id: 'exams', label: labels.exams, icon: 'EXM' },
    { id: 'grades', label: labels.grades, icon: 'GRD' },
    { id: 'assignments', label: labels.assignments, icon: 'ASN' },
    { id: 'attendance', label: labels.attendance, icon: 'ATT' },
    { id: 'messages', label: labels.messages, icon: 'MSG' },
    { id: 'profile', label: labels.profile, icon: 'PRF' }
  ];

  if (hasAdminAccess(user)) {
    menuItems.push({ id: 'security', label: labels.security || 'Security Center', icon: 'SEC' });
    menuItems.push({ id: 'userManagement', label: labels.userManagement, icon: 'USR' });
    menuItems.push({ id: 'integrations', label: labels.integrations, icon: 'INT' });
  }

  const handleNavigate = (page) => {
    setActivePage(page);
    onClose();
  };

  const groups = [
    { id: 'home', title: null, items: menuItems.filter(item => item.id === 'dashboard') },
    { id: 'learning', title: copy.learning, items: menuItems.filter(item => ['courses', 'schedule', 'exams', 'grades', 'assignments', 'attendance'].includes(item.id)) },
    { id: 'account', title: copy.account, items: menuItems.filter(item => ['messages', 'profile'].includes(item.id)) },
    { id: 'admin', title: copy.admin, items: menuItems.filter(item => ['security', 'userManagement', 'integrations'].includes(item.id)) }
  ].filter(group => group.items.length);

  return (
    <>
      {isOpen && <div className="sidebar-overlay" onClick={onClose}></div>}
      <aside ref={panel} id="campusos-navigation" className={`sidebar ${isOpen ? 'open' : ''}`}
        inert={isMobile && !isOpen ? true : undefined}
        role={isMobile && isOpen ? 'dialog' : undefined}
        aria-modal={isMobile && isOpen ? true : undefined}
        aria-label={isMobile && isOpen ? copy.navigation : undefined}>
        {isMobile && <button type="button" className="sidebar-close" onClick={onClose} aria-label={copy.close}>
          <span>{copy.navigation}</span><span aria-hidden="true">×</span>
        </button>}
        <nav className="sidebar-nav" aria-label="Primary navigation">
          {groups.map(group => <div className="nav-group" key={group.id}>
            {group.title && <p className="nav-group-label">{group.title}</p>}
            {group.items.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activePage === item.id ? 'active' : ''}`}
              onClick={() => handleNavigate(item.id)}
              aria-current={activePage === item.id ? 'page' : undefined}
              aria-label={`Open ${item.label}`}
            >
              <span className="nav-icon"><NavigationIcon name={item.id} /></span>
              <span className="nav-label">{item.label}</span>
            </button>
          ))}</div>)}
        </nav>
      </aside>
    </>
  );
}

export default Sidebar;
