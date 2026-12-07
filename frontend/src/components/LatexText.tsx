import React from 'react';
import katex from 'katex';

export function LatexText({
  formula,
  displayMode = false,
  className = '',
}: {
  formula?: string | null;
  displayMode?: boolean;
  className?: string;
}) {
  if (!formula) return null;
  let html = '';
  try {
    html = katex.renderToString(formula, {
      throwOnError: false,
      displayMode,
    });
  } catch {
    return <code className="text-sm bg-slate-100 px-1.5 py-0.5 rounded">{formula}</code>;
  }
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
