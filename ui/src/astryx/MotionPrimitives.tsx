import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface ConfirmPulseResult {
  pulsing: boolean;
  pulseProps: { 'data-pulse': string; className: string };
  triggerPulse: () => void;
}

export function useConfirmPulse(): ConfirmPulseResult {
  const [pulsing, setPulsing] = useState<boolean>(false);
  const timerRef = useRef<number | null>(null);

  const triggerPulse = useCallback((): void => {
    setPulsing(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setPulsing(false), 280);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    pulsing,
    pulseProps: {
      'data-pulse': pulsing ? 'confirmed' : 'idle',
      className: 'ui-pulse-confirm',
    },
    triggerPulse,
  };
}

export function ExpandMorph({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="ui-expand-morph" data-open={open ? 'true' : 'false'} aria-hidden={!open}>
      <div className="ui-expand-morph-inner">{children}</div>
    </div>
  );
}

export function IconCrossfade({
  active,
  whenActive,
  whenIdle,
  label,
}: {
  active: boolean;
  whenActive: React.ReactNode;
  whenIdle: React.ReactNode;
  label: string;
}): React.ReactElement {
  return (
    <span className="ui-icon-morph" aria-label={label}>
      <span className="ui-icon-morph-layer" data-active={active ? 'true' : 'false'} aria-hidden={!active}>
        {whenActive}
      </span>
      <span className="ui-icon-morph-layer" data-active={!active ? 'true' : 'false'} aria-hidden={active}>
        {whenIdle}
      </span>
    </span>
  );
}

export function RubberBandScroll({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}): React.ReactElement {
  const [stretchPx, setStretchPx] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>): void => {
    const elem = containerRef.current;
    if (!elem) return;
    const atTop = elem.scrollTop <= 0 && ev.deltaY < 0;
    const atBottom = elem.scrollTop + elem.clientHeight >= elem.scrollHeight - 1 && ev.deltaY > 0;
    if (atTop || atBottom) {
      setStretchPx(Math.max(-14, Math.min(14, -ev.deltaY * 0.12)));
      window.setTimeout(() => setStretchPx(0), 140);
    }
  };

  const handleTouchStart = (ev: React.TouchEvent<HTMLDivElement>): void => {
    if (ev.touches.length > 0) touchStartYRef.current = ev.touches[0].clientY;
  };

  const handleTouchMove = (ev: React.TouchEvent<HTMLDivElement>): void => {
    const elem = containerRef.current;
    if (!elem || touchStartYRef.current === null || ev.touches.length === 0) return;
    const deltaY = ev.touches[0].clientY - touchStartYRef.current;
    const atTop = elem.scrollTop <= 0 && deltaY > 0;
    const atBottom = elem.scrollTop + elem.clientHeight >= elem.scrollHeight - 1 && deltaY < 0;
    if (atTop || atBottom) {
      setStretchPx(Math.max(-18, Math.min(18, deltaY * 0.25)));
    }
  };

  const handleTouchEnd = (): void => {
    touchStartYRef.current = null;
    setStretchPx(0);
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={`ui-rubber-scroll ${className}`.trim()}
      data-overscroll="rubber-band"
      style={{ ...style, transform: stretchPx === 0 ? style?.transform : `translateY(${stretchPx}px)` }}
    >
      {children}
    </div>
  );
}

export function MaskRevealDialog({
  open,
  title,
  onClose,
  children,
  maxWidth,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}): React.ReactElement | null {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel) {
      const auto = panel.querySelector<HTMLElement>('[autofocus]');
      if (auto) {
        auto.focus();
      } else {
        const firstFocus = panel.querySelector<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        (firstFocus || panel).focus();
      }
    }
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        onClose();
        return;
      }
      if (ev.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openerRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="ui-focus-scrim"
      role="presentation"
      onMouseDown={(ev): void => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        data-testid="dialog.surface"
        aria-modal="true"
        aria-label={title}
        className="ui-focus-panel ui-mask-reveal"
        style={maxWidth ? { maxWidth } : undefined}
      >
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between', marginBottom: 'var(--sp-4)' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button type="button" data-testid="dialog.close" data-frequency="frequent" onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function MoreOptionsMenu({
  label = 'More options',
  children,
}: {
  label?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState<boolean>(false);

  return (
    <div style={{ width: '100%' }}>
      <button
        type="button"
        data-testid="more.toggle"
        aria-expanded={open}
        data-frequency="frequent"
        data-more-options="true"
        className={open ? 'ui-btn-active' : ''}
        onClick={(): void => setOpen((prev) => !prev)}
      >
        {label}
      </button>
      <ExpandMorph open={open}>
        <div className="foss-more-drawer">{children}</div>
      </ExpandMorph>
    </div>
  );
}

export function LabeledField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className="foss-field-group">
      <span className="foss-field-label">{label}</span>
      {children}
    </label>
  );
}

export function WheelSafeNumberInput({
  value,
  onChange,
  ariaLabel,
  id,
  min,
  max,
  step = 'any',
}: {
  value: number;
  onChange: (nextVal: number) => void;
  ariaLabel: string;
  id?: string;
  min?: number;
  max?: number;
  step?: string | number;
}): React.ReactElement {
  return (
    <input
      id={id}
      data-testid="numeric.input"
      type="number"
      aria-label={ariaLabel}
      value={value}
      min={min}
      max={max}
      step={step}
      onWheel={(ev): void => ev.currentTarget.blur()}
      onChange={(ev): void => {
        const parsed = Number(ev.target.value);
        if (!Number.isNaN(parsed)) onChange(parsed);
      }}
    />
  );
}

export function StyledFilePicker({
  label,
  accept,
  multiple = false,
  onSelectFiles,
  fileName,
}: {
  label: string;
  accept?: string;
  multiple?: boolean;
  onSelectFiles: (files: File[]) => void;
  fileName?: string;
}): React.ReactElement {
  const [dragging, setDragging] = useState<boolean>(false);

  return (
    <label
      className="ui-file-dropzone ui-pulse-confirm"
      data-testid="file.picker"
      data-drag={dragging ? 'true' : 'false'}
      onDragOver={(ev): void => {
        ev.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(): void => setDragging(false)}
      onDrop={(ev): void => {
        ev.preventDefault();
        setDragging(false);
        const dropped = ev.dataTransfer.files ? Array.from(ev.dataTransfer.files) : [];
        if (dropped.length > 0) onSelectFiles(dropped);
      }}
    >
      <input
        type="file"
        data-testid="file.picker.input"
        className="ui-file-input"
        accept={accept}
        multiple={multiple}
        onChange={(ev): void => {
          const picked = ev.target.files ? Array.from(ev.target.files) : [];
          if (picked.length > 0) onSelectFiles(picked);
        }}
      />
      <span>{dragging ? 'Drop files to load' : fileName ? `Loaded: ${fileName} (drop or click to replace)` : label}</span>
    </label>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}): React.ReactElement | null {
  return (
    <MaskRevealDialog open={open} title={title} onClose={onCancel}>
      <p className="ui-selectable-text" style={{ margin: 0 }}>
        {message}
      </p>
      <div className="foss-row-wrap" style={{ justifyContent: 'flex-end', marginTop: 'var(--sp-4)' }}>
        <button type="button" data-testid="confirm.cancel" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" data-testid="confirm.accept" className="ui-btn-primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </MaskRevealDialog>
  );
}
