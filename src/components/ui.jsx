import React, { useCallback } from "react";
import { X, CheckCircle2, AlertCircle } from "lucide-react";
import { useEscape, useLockBody } from "../hooks";

export function LogoMark({ size = 40, className = "" }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="6" y="26" width="52" height="28" fill="#3B3B92" />
      <ellipse cx="32" cy="40" rx="13" ry="11" fill="#fff" />
      <path d="M31.5 42C31 30 33 19 41 6" stroke="#24609F" strokeWidth="4.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Brand({ light = false }) {
  return (
    <span className={"brand" + (light ? " brand--light" : "")}>
      <LogoMark size={38} />
      <span className="brand__text">
        <b>URUETA</b>
        <small>DERMATÓLOGO</small>
      </span>
    </span>
  );
}

/** Modal accesible: hoja inferior en móvil, ventana centrada en escritorio. */
export function Modal({ open, onClose, title, children, wide = false, labelledBy }) {
  const close = useCallback(() => onClose?.(), [onClose]);
  useEscape(close, open);
  useLockBody(open);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={"sheet" + (wide ? " sheet--wide" : "")} role="dialog" aria-modal="true" aria-labelledby={labelledBy || "modal-title"}>
        <div className="sheet__grip" aria-hidden="true" />
        <button type="button" className="icon-btn sheet__close" onClick={close} aria-label="Cerrar">
          <X size={20} />
        </button>
        {title && <h2 id="modal-title" className="sheet__title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function Toast({ toast, onClose }) {
  if (!toast) return null;
  const Icon = toast.tone === "error" ? AlertCircle : CheckCircle2;
  return (
    <div key={toast.key} className={"toast toast--" + toast.tone} role="status" aria-live="polite" onClick={onClose}>
      <Icon size={18} />
      <span>{toast.text}</span>
    </div>
  );
}

export function Img({ src, alt = "", className = "", eager = false, ...rest }) {
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchpriority={eager ? "high" : undefined}
      onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
      {...rest}
    />
  );
}
