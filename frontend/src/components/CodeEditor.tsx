import React from 'react';

const LANGUAGES = [
  { value: 'python', label: 'Python 3' },
  { value: 'java', label: 'Java' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'javascript', label: 'JavaScript (Node)' },
  { value: 'sql', label: 'SQL (Isolated Sandbox)' },
];

export function CodeEditor({
  language,
  onLanguageChange,
  value,
  onChange,
  readOnly = false,
  allowLanguageSwitch = true,
  height = '280px',
}: {
  language: string;
  onLanguageChange?: (lang: string) => void;
  value: string;
  onChange: (val: string) => void;
  readOnly?: boolean;
  allowLanguageSwitch?: boolean;
  height?: string;
}) {
  const lines = (value || '').split('\n').length;

  return (
    <div className="rounded-xl border border-slate-700 bg-[#0B1324] text-slate-100 overflow-hidden shadow-inner">
      <div className="flex items-center justify-between px-4 py-2 bg-[#131F3A] border-b border-slate-700/80 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          <span className="ml-2 font-mono text-slate-300 uppercase">{language}</span>
        </div>
        {allowLanguageSwitch && onLanguageChange && (
          <select
            value={language}
            disabled={readOnly}
            onChange={(e) => onLanguageChange(e.target.value)}
            className="bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-violet-500"
          >
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex font-mono text-sm" style={{ minHeight: height }}>
        <div className="select-none py-3 px-3 text-right text-slate-500 bg-[#0E182D] border-r border-slate-800 min-w-[44px] leading-6">
          {Array.from({ length: Math.max(10, lines) }).map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`// Write your ${language} solution here...`}
          className="flex-1 bg-transparent p-3 text-emerald-100 placeholder-slate-500 focus:outline-none resize-y leading-6 font-mono w-full"
          style={{ minHeight: height }}
        />
      </div>
    </div>
  );
}
