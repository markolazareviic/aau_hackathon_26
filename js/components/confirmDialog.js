/*
 * Small "Are you sure?" dialog. Resolves true when confirmed, false on cancel / Esc / outside click.
 *   if (await confirmDialog({ title: 'Cancel this reservation?', text: '…', confirmLabel: 'Yes, cancel' })) …
 */
import { esc } from '../utils/dom.js';

export function confirmDialog({ title, text = '', confirmLabel = 'Confirm', cancelLabel = 'Keep it', danger = true }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'confirm-dialog';
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.innerHTML = `
      <div class="confirm-dialog-inner">
        <h2 id="confirm-title">${esc(title)}</h2>
        ${text ? `<p class="muted">${text}</p>` : ''}
        <div class="confirm-dialog-actions">
          <button type="button" class="btn btn--ghost" data-answer="no">${esc(cancelLabel)}</button>
          <button type="button" class="btn${danger ? ' btn--danger' : ''}" data-answer="yes">${esc(confirmLabel)}</button>
        </div>
      </div>`;
    document.body.append(dialog);

    let answer = false;
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) return dialog.close(); // outside click
      const button = event.target.closest('[data-answer]');
      if (!button) return;
      answer = button.dataset.answer === 'yes';
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });

    dialog.showModal();
    dialog.querySelector('[data-answer="no"]').focus();
  });
}
