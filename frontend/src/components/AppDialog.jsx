import { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n';
import { registerDialogHost } from './appDialogService';
import './AppDialog.css';

// In-app replacement for window.alert / window.confirm.
// Mounted once in App; pages call confirmAction() or showNotice() from appDialogService.js.
export default function AppDialogHost({ language = 'English' }) {
  const [queue, setQueue] = useState([]);
  const dialogRef = useRef(null);
  const confirmRef = useRef(null);
  const current = queue[0] || null;

  useEffect(() => {
    return registerDialogHost((request) => setQueue((items) => [...items, request]));
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!current || !dialog) return;
    if (!dialog.open) dialog.showModal?.();
    confirmRef.current?.focus();
  }, [current]);

  const close = (result) => {
    if (!current) return;
    current.resolve(result);
    dialogRef.current?.close?.();
    setQueue((items) => items.slice(1));
  };

  if (!current) return null;

  const isConfirm = current.kind === 'confirm';
  const title = current.title || (isConfirm
    ? tr(language, 'Ырастаңыз', 'Please confirm')
    : current.tone === 'info'
      ? tr(language, 'Маалымат', 'Notice')
      : tr(language, 'Аракет аткарылган жок', 'Action failed'));
  const confirmLabel = current.confirmLabel || (isConfirm ? tr(language, 'Ырастоо', 'Confirm') : tr(language, 'Макул', 'OK'));

  return (
    <dialog
      ref={dialogRef}
      className={`app-dialog ${current.danger ? 'app-dialog-danger' : ''} ${!isConfirm && current.tone !== 'info' ? 'app-dialog-error' : ''}`}
      role={isConfirm ? 'alertdialog' : 'dialog'}
      aria-labelledby="app-dialog-title"
      aria-describedby="app-dialog-message"
      onCancel={(event) => { event.preventDefault(); close(false); }}
    >
      <h2 id="app-dialog-title">{title}</h2>
      <p id="app-dialog-message">{current.message}</p>
      <div className="app-dialog-actions">
        {isConfirm && (
          <button type="button" className="btn-secondary" onClick={() => close(false)}>
            {tr(language, 'Жокко чыгаруу', 'Cancel')}
          </button>
        )}
        <button
          ref={confirmRef}
          type="button"
          className={current.danger ? 'btn-danger' : 'btn-primary'}
          onClick={() => close(true)}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
