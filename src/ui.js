import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// ---------- iconos ----------
const Svg = ({ children, size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const IconNotas = (p) => <Svg {...p}><path d="M4 5h16M4 12h16M4 19h10" /><path d="m17 17 1.6 1.6L22 15" /></Svg>;
export const IconEstudiantes = (p) => <Svg {...p}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.8.8 3 2.6 3 5.6" /></Svg>;
export const IconMaterias = (p) => <Svg {...p}><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></Svg>;
export const IconBoletin = (p) => <Svg {...p}><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" /></Svg>;
export const IconColegio = (p) => <Svg {...p}><path d="M3 10 12 4l9 6" /><path d="M5 10v9h14v-9M9 19v-5h6v5" /></Svg>;
export const IconPlus = (p) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const IconChevronL = (p) => <Svg {...p}><path d="m15 18-6-6 6-6" /></Svg>;
export const IconChevronR = (p) => <Svg {...p}><path d="m9 18 6-6-6-6" /></Svg>;
export const IconPrint = (p) => <Svg {...p}><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3" /><path d="M7 14h10v7H7z" /></Svg>;
export const IconDownload = (p) => <Svg {...p}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></Svg>;
export const IconUpload = (p) => <Svg {...p}><path d="M12 16V5M7 9l5-5 5 5M5 20h14" /></Svg>;
export const IconEdit = (p) => <Svg {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></Svg>;
export const IconTrash = (p) => <Svg {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>;
export const IconClose = (p) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const IconCheck = (p) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7" /></Svg>;
export const IconCopy = (p) => <Svg {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></Svg>;
export const IconUp = (p) => <Svg {...p}><path d="m6 14 6-6 6 6" /></Svg>;
export const IconDown = (p) => <Svg {...p}><path d="m6 10 6 6 6-6" /></Svg>;

// ---------- piezas básicas ----------
export function Avatar({ student, size = 40 }) {
  const ini = ((student.first || '?')[0] + (student.last || '')[0]).toUpperCase();
  return student.photo ? (
    <img className="avatar" src={student.photo} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className="avatar ini" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">{ini}</span>
  );
}

export const Field = ({ label, hint, children }) => (
  <label className="field">
    <span className="lbl">{label}</span>
    {children}
    {hint && <span className="hint">{hint}</span>}
  </label>
);

export const Empty = ({ title, children }) => (
  <div className="empty">
    <h3>{title}</h3>
    <p>{children}</p>
  </div>
);

export function Sheet({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="sheet-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><IconClose /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- confirmaciones y avisos ----------
const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

export function UIProvider({ children }) {
  const [dlg, setDlg] = useState(null);
  const [toasts, setToasts] = useState([]);
  const resolver = useRef(null);

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        resolver.current = resolve;
        setDlg(opts);
      }),
    []
  );
  const close = (v) => {
    setDlg(null);
    resolver.current && resolver.current(v);
  };
  const toast = useCallback((msg) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  return (
    <UICtx.Provider value={{ confirm, toast }}>
      {children}
      {dlg && (
        <Sheet
          title={dlg.title}
          onClose={() => close(false)}
          footer={
            <>
              <button className="btn" onClick={() => close(false)}>Cancelar</button>
              <button className={'btn ' + (dlg.danger ? 'danger' : 'primary')} onClick={() => close(true)}>{dlg.ok || 'Aceptar'}</button>
            </>
          }
        >
          <p className="confirm-text">{dlg.body}</p>
        </Sheet>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">{t.msg}</div>
        ))}
      </div>
    </UICtx.Provider>
  );
}
