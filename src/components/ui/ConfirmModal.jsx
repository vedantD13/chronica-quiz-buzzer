import React from 'react';
import { Warning } from '@phosphor-icons/react';
import { Modal } from './Modal';
import { Button } from './Button';

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message,
  confirmLabel = 'Confirm',
  confirmVariant = 'danger',
  busy = false,
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-burgundy/10 border border-burgundy/25 text-burgundy flex items-center justify-center shrink-0">
            <Warning size={22} weight="duotone" />
          </div>
          <p className="text-sm text-navy leading-relaxed pt-1">{message}</p>
        </div>

        <div className="flex justify-end gap-2.5 pt-2 border-t border-parchment-dark">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            disabled={busy}
            onClick={() => {
              onConfirm?.();
            }}
          >
            {busy ? 'Processing…' : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
