// Imperative API for the in-app dialogs rendered by <AppDialogHost> (components/AppDialog.jsx).
let enqueueDialog = null;

export const registerDialogHost = (enqueue) => {
  enqueueDialog = enqueue;
  return () => {
    if (enqueueDialog === enqueue) enqueueDialog = null;
  };
};

const openDialog = (request) => new Promise((resolve) => {
  if (!enqueueDialog) {
    // No host mounted (should not happen in the app): never auto-confirm a destructive action.
    console.warn('AppDialogHost is not mounted:', request.message);
    resolve(false);
    return;
  }
  enqueueDialog({ ...request, resolve });
});

// Resolves true when the user confirms, false when they cancel or press Escape.
export const confirmAction = ({ title = '', message, confirmLabel = '', danger = false }) => (
  openDialog({ kind: 'confirm', title, message, confirmLabel, danger })
);

// Shows a message with a single OK button. `tone` is 'error' (default) or 'info'.
export const showNotice = ({ title = '', message, tone = 'error' }) => (
  openDialog({ kind: 'notice', title, message, tone })
);
