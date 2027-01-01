import { useMemo, useState } from 'react';
import { api } from '../api';
import { tr } from '../i18n';
import { confirmAction, showNotice } from './appDialogService';
import { findClassBlock, formatChangeDate, kindLabel, movedTarget, nextDateForDay, slotStart, todayIso } from './scheduleChangeUtils';

// Teacher/admin: change one date of the class open in the edit window.
export function ClassDateChange({ entries, entry, exceptions, language, onChanged }) {
  const block = useMemo(() => findClassBlock(entries, entry), [entries, entry]);
  const blockIds = useMemo(() => new Set(block.map((item) => Number(item.id))), [block]);
  const [date, setDate] = useState(() => nextDateForDay(entry.day));
  const [kind, setKind] = useState('cancelled');
  const [reason, setReason] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [newTime, setNewTime] = useState('');
  const [busy, setBusy] = useState(false);

  const existing = useMemo(() => {
    const byDate = new Map();
    exceptions.filter((item) => blockIds.has(Number(item.schedule_id))).forEach((item) => {
      if (!byDate.has(item.date)) byDate.set(item.date, item);
    });
    return [...byDate.values()].sort((left, right) => left.date.localeCompare(right.date));
  }, [blockIds, exceptions]);

  const save = async () => {
    if (kind === 'moved' && !newRoom.trim() && !newTime.trim()) {
      showNotice({ message: tr(language, 'Жаңы бөлмөнү же убакытты жазыңыз.', 'Enter a new room or time.'), tone: 'info' });
      return;
    }
    setBusy(true);
    try {
      await Promise.all(block.map((item) => api.saveScheduleException(item.id, date, {
        kind,
        reason: reason.trim(),
        newRoom: kind === 'moved' ? newRoom.trim() : '',
        newTimeSlot: kind === 'moved' ? newTime.trim() : ''
      })));
      setReason('');
      await onChanged();
    } catch (error) {
      showNotice({ message: error.message || tr(language, 'Өзгөртүүнү сактоо ишке ашкан жок', 'Failed to save the change') });
    } finally {
      setBusy(false);
    }
  };

  const restore = async (changeDate) => {
    const confirmed = await confirmAction({
      message: tr(language, 'Сабак бул күнү жадыбал боюнча өтөбү?', 'Restore the class on this date?'),
      confirmLabel: tr(language, 'Калыбына келтирүү', 'Restore')
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const ids = exceptions
        .filter((item) => item.date === changeDate && blockIds.has(Number(item.schedule_id)))
        .map((item) => item.schedule_id);
      await Promise.all(ids.map((id) => api.deleteScheduleException(id, changeDate)));
      await onChanged();
    } catch (error) {
      showNotice({ message: error.message || tr(language, 'Калыбына келтирүү ишке ашкан жок', 'Failed to restore the class') });
    } finally {
      setBusy(false);
    }
  };

  const first = block[0];
  const last = block[block.length - 1];
  const span = `${slotStart(first.original_time_slot || first.time_slot)}–${String(last.original_time_slot || last.time_slot).split('-').pop()}`;

  return (
    <section className="schedule-date-change" aria-label={tr(language, 'Бир күндү өзгөртүү', 'Change one date')}>
      <h4>{tr(language, 'Бир күндү өзгөртүү', 'Change one date')} <span>{span}</span></h4>
      <div className="schedule-date-change-row">
        <label className="form-group">
          <span>{tr(language, 'Күнү', 'Date')}</span>
          <input type="date" value={date} min={todayIso()} onChange={(event) => setDate(event.target.value)} />
        </label>
        <div className="schedule-date-change-kind" role="group" aria-label={tr(language, 'Өзгөртүү', 'Change')}>
          <button type="button" className={kind === 'cancelled' ? 'active' : ''} aria-pressed={kind === 'cancelled'} onClick={() => setKind('cancelled')}>
            {tr(language, 'Сабакты жокко чыгаруу', 'Cancel class')}
          </button>
          <button type="button" className={kind === 'moved' ? 'active' : ''} aria-pressed={kind === 'moved'} onClick={() => setKind('moved')}>
            {tr(language, 'Которуу', 'Move')}
          </button>
        </div>
      </div>
      {kind === 'moved' && (
        <div className="schedule-date-change-row">
          <label className="form-group">
            <span>{tr(language, 'Жаңы бөлмө', 'New room')}</span>
            <input value={newRoom} maxLength={64} onChange={(event) => setNewRoom(event.target.value)} placeholder="B-204" />
          </label>
          <label className="form-group">
            <span>{tr(language, 'Жаңы убакыт', 'New time')}</span>
            <input value={newTime} maxLength={64} onChange={(event) => setNewTime(event.target.value)} placeholder="14:00-15:25" />
          </label>
        </div>
      )}
      <label className="form-group">
        <span>{tr(language, 'Себеби', 'Reason')}</span>
        <input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
      </label>
      <div className="form-actions">
        <button type="button" className="btn-primary" onClick={save} disabled={busy}>{tr(language, 'Өзгөртүүнү сактоо', 'Save change')}</button>
      </div>
      {existing.length > 0 && (
        <ul className="schedule-date-change-list">
          {existing.map((item) => (
            <li key={item.date} className="schedule-date-change-item">
              <span>
                <strong>{kindLabel(item.kind, language)}</strong>
                {' · '}{formatChangeDate(item.date, language)}
                {item.kind === 'moved' && movedTarget(item) ? ` → ${movedTarget(item)}` : ''}
                {item.reason ? ` · ${item.reason}` : ''}
              </span>
              <button type="button" className="btn-secondary" onClick={() => restore(item.date)} disabled={busy}>
                {tr(language, 'Калыбына келтирүү', 'Restore')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Student: upcoming one-date changes, one line per lesson and date.
export function ScheduleChangesList({ exceptions, language }) {
  const lines = useMemo(() => {
    const byKey = new Map();
    [...exceptions]
      .sort((left, right) => left.date.localeCompare(right.date) || String(left.time_slot).localeCompare(String(right.time_slot)))
      .forEach((item) => {
        const key = `${item.date}|${item.course_id || item.subject}|${item.kind}`;
        if (!byKey.has(key)) byKey.set(key, item);
      });
    return [...byKey.values()];
  }, [exceptions]);

  if (!lines.length) return null;
  return (
    <section className="schedule-changes" aria-label={tr(language, 'Өзгөртүүлөр', 'Changes')}>
      <h2>{tr(language, 'Өзгөртүүлөр', 'Changes')}</h2>
      <ul>
        {lines.map((item) => (
          <li key={`${item.id}`} className={`schedule-change ${item.kind}`}>
            <strong>{kindLabel(item.kind, language)}</strong>
            <span>{item.course_name || item.subject}</span>
            <span>{formatChangeDate(item.date, language)}, {slotStart(item.time_slot)}</span>
            {item.kind === 'moved' && movedTarget(item) && <span>→ {movedTarget(item)}</span>}
            {item.reason && <span className="schedule-change-reason">{item.reason}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

