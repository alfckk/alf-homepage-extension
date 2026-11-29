import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { dismissToast, toast } from '../store';
import { t } from '../lib/i18n';

/** Native <dialog> gives us focus trapping, Esc-to-close and the dialog ARIA role for free. */
export function Modal(props: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal?.();
    const onCancel = (e: Event) => {
      e.preventDefault();
      props.onClose();
    };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, []);
  const titleId = `dlg-${props.title.replace(/\W+/g, '-')}`;
  return (
    <dialog
      ref={ref}
      class={`modal ${props.wide ? 'modal-wide' : ''}`}
      aria-labelledby={titleId}
      onMouseDown={(e) => e.target === ref.current && props.onClose()}
    >
      <div class="modal-body">
        <h2 id={titleId}>{props.title}</h2>
        {props.children}
      </div>
    </dialog>
  );
}

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  heading?: boolean;
  indent?: boolean;
}

export function ContextMenu(props: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: props.x, top: props.y });

  useLayoutEffect(() => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.min(props.x, window.innerWidth - r.width - 8),
      top: Math.min(props.y, window.innerHeight - r.height - 8),
    });
    el.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [props.x, props.y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return;
      props.onClose();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div ref={ref} class="context-menu" role="menu" style={pos} onKeyDown={onKeyDown}>
      {props.items.map((item, i) =>
        item.heading ? (
          <div key={i} class="menu-heading">
            {item.label}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            class={`${item.danger ? 'danger' : ''} ${item.indent ? 'indent' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              props.onClose();
              item.onSelect?.();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}

export function Toast() {
  const current = toast.value;
  if (!current) return null;
  return (
    <div class="toast" role="status" aria-live="polite" key={current.id}>
      <span>{current.message}</span>
      {current.action && (
        <button
          class="toast-action"
          onClick={() => {
            current.action!.run();
            dismissToast();
          }}
        >
          {current.action.label}
        </button>
      )}
      <button class="icon-btn" aria-label={t('close')} onClick={dismissToast}>
        ×
      </button>
    </div>
  );
}

export function Icon(props: { name: 'gear' | 'plus' | 'dots' | 'grip' | 'chevron' | 'search' | 'close' }) {
  const paths: Record<string, string> = {
    gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5.1-1-.1-1 2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L15 2.5h-4l-.3 2.5a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6-.1 1 .1 1-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6Z',
    plus: 'M12 5v14M5 12h14',
    dots: 'M6 12h.01M12 12h.01M18 12h.01',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    chevron: 'm6 9 6 6 6-6',
    search: 'm21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z',
    close: 'M6 6l12 12M18 6 6 18',
  };
  const thick = props.name === 'dots' || props.name === 'grip';
  return (
    <svg class={`icon icon-${props.name}`} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width={thick ? 3.5 : 2} stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[props.name]} />
    </svg>
  );
}
