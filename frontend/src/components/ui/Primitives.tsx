import React, { useState } from 'react';
import { Loader2, Plus, Upload, X } from 'lucide-react';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-white rounded-3xl border border-indigo-100/90 shadow-sm min-w-0 max-w-full ${className}`}>
      {children}
    </div>
  );
}

export function CardChip({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center w-8 h-5 rounded-md bg-gradient-to-br from-[#FDE047] via-[#FACC15] to-[#F59E0B] shadow-xs border border-amber-300/60 shrink-0 ${className}`}
    >
      <span className="w-4 h-2.5 rounded-[2px] border border-amber-700/25" />
    </span>
  );
}

export type NotchedTone = 'brand' | 'navy' | 'purple' | 'emerald' | 'amber' | 'rose' | 'light';

const NOTCHED_TONE_SURFACE: Record<NotchedTone, string> = {
  brand: 'bg-gradient-to-br from-[#1D4ED8] via-[#3730A3] to-[#5B21B6] text-white',
  navy: 'bg-gradient-to-br from-[#0F1E3D] via-[#1E3A8A] to-[#3730A3] text-white',
  purple: 'bg-gradient-to-br from-[#312E81] via-[#4F46E5] to-[#6D28D9] text-white',
  emerald: 'bg-gradient-to-br from-[#0F1E3D] via-[#1D4ED8] to-[#0D9488] text-white',
  amber: 'bg-gradient-to-br from-[#1E1B4B] via-[#3730A3] to-[#B45309] text-white',
  rose: 'bg-gradient-to-br from-[#1E1B4B] via-[#4C1D95] to-[#BE123C] text-white',
  light: 'bg-gradient-to-br from-white via-slate-50/95 to-indigo-50/70 text-[#0F1E3D] ring-1 ring-inset ring-indigo-200/80',
};

const NOTCHED_TONE_CORNER: Record<NotchedTone, string> = {
  brand: 'bg-gradient-to-br from-[#1E40AF] to-[#4F46E5] hover:from-[#1D4ED8] hover:to-[#6D28D9] text-white',
  navy: 'bg-gradient-to-br from-[#0F1E3D] to-[#2563EB] hover:from-[#1E3A8A] hover:to-[#4F46E5] text-white',
  purple: 'bg-gradient-to-br from-[#4338CA] to-[#7C3AED] hover:from-[#3730A3] hover:to-[#6D28D9] text-white',
  emerald: 'bg-gradient-to-br from-[#1E3A8A] to-[#0D9488] hover:from-[#1D4ED8] hover:to-[#0F766E] text-white',
  amber: 'bg-gradient-to-br from-[#3730A3] to-[#D97706] hover:from-[#312E81] hover:to-[#B45309] text-white',
  rose: 'bg-gradient-to-br from-[#4C1D95] to-[#E11D48] hover:from-[#3B0764] hover:to-[#BE123C] text-white',
  light: 'bg-gradient-to-br from-[#1D4ED8] to-[#5B21B6] hover:from-[#1E40AF] hover:to-[#6D28D9] text-white',
};

export function NotchedCard({
  children,
  className = '',
  surfaceClassName = '',
  tone = 'light',
  compact = false,
  cornerIcon,
  onCornerClick,
  cornerTitle,
  cornerDisabled = false,
  cornerButtonClassName = '',
}: {
  children: React.ReactNode;
  className?: string;
  surfaceClassName?: string;
  tone?: NotchedTone;
  compact?: boolean;
  cornerIcon?: React.ReactNode;
  onCornerClick?: () => void;
  cornerTitle?: string;
  cornerDisabled?: boolean;
  cornerButtonClassName?: string;
}) {
  const cornerSize = compact ? 'w-8 h-8 sm:w-9 sm:h-9' : 'w-11 h-11';
  const cornerClasses = `absolute bottom-0 right-0 ${cornerSize} rounded-full flex items-center justify-center shadow-md ring-2 ring-white/80 transition-all duration-200 ${NOTCHED_TONE_CORNER[tone]} ${cornerButtonClassName}`;
  const maskClass = compact ? 'notched-card-mask-sm rounded-2xl min-h-[96px] sm:min-h-[112px] p-2.5 sm:p-4' : 'notched-card-mask rounded-3xl min-h-[128px] p-4 sm:p-5';

  return (
    <div
      className={`relative group min-w-0 max-w-full drop-shadow-[0_6px_16px_rgba(15,30,61,0.10)] hover:drop-shadow-[0_10px_22px_rgba(37,99,235,0.16)] transition-all ${className}`}
    >
      <div
        className={`${maskClass} h-full overflow-hidden flex flex-col justify-between ${NOTCHED_TONE_SURFACE[tone]} ${surfaceClassName}`}
      >
        {children}
      </div>

      {onCornerClick ? (
        <button
          type="button"
          onClick={onCornerClick}
          disabled={cornerDisabled}
          title={cornerTitle}
          aria-label={cornerTitle || 'Card action'}
          className={`${cornerClasses} cursor-pointer group-hover:scale-105 disabled:opacity-45 disabled:cursor-not-allowed`}
        >
          {cornerIcon ?? <Plus className="w-4 h-4 sm:w-5 sm:h-5" />}
        </button>
      ) : (
        <div
          title={cornerTitle}
          className={`${cornerClasses} pointer-events-none group-hover:scale-105`}
        >
          {cornerIcon ?? <Plus className="w-4 h-4 sm:w-5 sm:h-5" />}
        </div>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  icon,
  accent = 'purple',
  onClick,
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  accent?: 'navy' | 'purple' | 'emerald' | 'amber' | 'rose';
  onClick?: () => void;
}) {
  return (
    <NotchedCard
      compact
      tone={accent}
      cornerIcon={icon}
      onCornerClick={onClick}
      cornerTitle={label}
    >
      <div className="flex items-center justify-between gap-1 sm:gap-2 min-w-0">
        <CardChip className="w-5 h-3.5 sm:w-7 sm:h-4.5" />
        <p className="text-[9px] sm:text-[11px] font-semibold uppercase tracking-wider text-white/80 truncate text-right">
          {label}
        </p>
      </div>

      <div className="mt-2 sm:mt-2.5 pr-9 sm:pr-11 min-w-0">
        <p className="text-base sm:text-xl lg:text-2xl leading-tight font-bold text-white break-words">{value}</p>
        {subtext ? (
          <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-white/75 truncate">{subtext}</p>
        ) : (
          <div className="mt-1.5 sm:mt-2 space-y-1" aria-hidden="true">
            <div className="h-1 w-7 sm:w-9 rounded-full bg-white/35" />
            <div className="h-1 w-4 sm:w-5 rounded-full bg-white/20" />
          </div>
        )}
      </div>
    </NotchedCard>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const variants = {
    primary: 'bg-violet-700 hover:bg-violet-800 text-white shadow-sm',
    secondary: 'bg-[#0F1E3D] hover:bg-[#192F5E] text-white shadow-sm',
    outline: 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-700',
    danger: 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm',
    ghost: 'hover:bg-slate-100 text-slate-700',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-base',
  };
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'slate',
}: {
  children: React.ReactNode;
  tone?: 'slate' | 'green' | 'red' | 'amber' | 'purple' | 'navy';
}) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    red: 'bg-rose-50 text-rose-700 border-rose-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    purple: 'bg-violet-50 text-violet-700 border-violet-200',
    navy: 'bg-blue-950/10 text-[#0F1E3D] border-blue-900/20',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${maxWidth} max-h-[92dvh] flex flex-col border border-slate-200 overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 shrink-0">
          <h3 className="text-base sm:text-lg font-semibold text-[#0F1E3D] truncate">{title}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden min-w-0">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  loading = false,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-slate-600 mb-6">{message}</p>
      <div className="flex justify-end gap-3">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" loading={loading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="p-10 text-center flex flex-col items-center justify-center">
      <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-700 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h4 className="text-base font-semibold text-[#0F1E3D]">{title}</h4>
      <p className="text-sm text-slate-500 mt-1 max-w-md">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

export function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[300px]">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-violet-700" />
        <p className="text-sm text-slate-500 font-medium">Loading workspace...</p>
      </div>
    </div>
  );
}

export function FileUploadButton({
  accept,
  multiple = false,
  required = false,
  buttonLabel,
  helperText,
  fileNames,
  onFilesSelected,
  className = '',
}: {
  accept?: string;
  multiple?: boolean;
  required?: boolean;
  buttonLabel?: string;
  helperText?: string;
  fileNames?: string[];
  onFilesSelected: (files: FileList) => void;
  className?: string;
}) {
  const [internalNames, setInternalNames] = useState<string[]>([]);
  const displayNames = fileNames ?? internalNames;
  const labelText = buttonLabel ?? (multiple ? 'Choose Files' : 'Choose File');

  return (
    <div
      className={`relative group flex flex-wrap items-center gap-3 p-3 sm:p-3.5 rounded-2xl border-2 border-dashed border-indigo-200 hover:border-indigo-400 bg-gradient-to-br from-indigo-50/50 via-white to-violet-50/40 transition-colors cursor-pointer min-w-0 ${className}`}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        required={required}
        aria-label={labelText}
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length > 0) {
            setInternalNames(Array.from(list).map((f) => f.name));
            onFilesSelected(list);
          }
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
      />
      <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#0F1E3D] via-[#1D4ED8] to-[#5B21B6] group-hover:brightness-110 text-white text-xs font-semibold shadow-xs shrink-0 transition-all">
        <Upload className="w-3.5 h-3.5" />
        {labelText}
      </span>
      <div className="min-w-0 flex-1">
        {displayNames.length > 0 ? (
          <p className="text-xs font-semibold text-emerald-700 truncate">
            {displayNames.length === 1 ? displayNames[0] : `${displayNames.length} files selected (${displayNames.join(', ')})`}
          </p>
        ) : (
          <p className="text-xs text-slate-500 truncate">{helperText || 'Click or drop a file here'}</p>
        )}
      </div>
    </div>
  );
}
