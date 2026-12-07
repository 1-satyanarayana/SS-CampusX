import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  Bold, Italic, Underline, Strikethrough, Subscript, Superscript, Eraser, Paintbrush,
  Type, Palette, Highlighter, PaintBucket, CaseSensitive,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered, Indent, Outdent,
  Quote, Image as ImageIcon, Table as TableIcon, Link as LinkIcon, Video, Volume2,
  Paperclip, Minus, SeparatorHorizontal, Sigma, Omega, Undo2, Redo2, CheckSquare,
  Search, Copy, ClipboardPaste, Scissors, Code, FileCode2, Maximize2, Minimize2,
  Eye, FileCode, Keyboard, Save, ChevronDown, ChevronUp, Trash2,
} from 'lucide-react';
import { highlightCodeToHtml, RichTextContent, sanitizeRichHtml, stripHtmlToText } from './RichTextContent';
import { Button, Modal } from './ui/Primitives';

interface RichTextEditorProps {
  label?: string;
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  autosaveKey?: string;
  compact?: boolean;
  minHeight?: string;
  onCollapse?: () => void;
}

const FONT_FAMILIES = [
  'Inter, sans-serif',
  'Arial, sans-serif',
  'Georgia, serif',
  'Times New Roman, serif',
  'Verdana, sans-serif',
  'Courier New, monospace',
  'JetBrains Mono, monospace',
];

const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'];
const LINE_SPACINGS = ['1.0', '1.15', '1.5', '2.0', '2.5'];
const PARAGRAPH_SPACINGS = ['0px', '6px', '12px', '18px', '24px'];

const MATH_TEMPLATES = {
  fractions: { label: 'Fractions', latex: '\\frac{a}{b}' },
  sqrt: { label: 'Square Root', latex: '\\sqrt{x^2 + y^2}' },
  powers: { label: 'Powers & Indices', latex: 'x^{n} + a_{i}' },
  integral: { label: 'Integral', latex: '\\int_{a}^{b} f(x)\\,dx' },
  summation: { label: 'Summation', latex: '\\sum_{i=1}^{n} x_i' },
  matrices: { label: 'Matrices', latex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  chemistry: { label: 'Chemical Formula', latex: '2H_{2} + O_{2} \\xrightarrow{\\Delta} 2H_{2}O' },
  physics: { label: 'Physics Formula', latex: '\\Delta E = h\\nu = \\frac{hc}{\\lambda}' },
};

const GREEK_SYMBOLS = ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'π', 'ρ', 'σ', 'τ', 'φ', 'ω', 'Δ', 'Σ', 'Ω'];
const MATH_SYMBOLS = ['≤', '≥', '≠', '≈', '≡', '∀', '∃', '∈', '∉', '⊂', '∪', '∩', '∇', '∂', '∝', '∴', '∵'];
const PHYSICS_CHEM_SYMBOLS = ['ℏ', 'Å', '℃', '℉', '⇌', '→', '↑', '↓', '⚡', '⊕', '⊗'];
const CURRENCY_SYMBOLS = ['₹', '$', '€', '£', '¥', '₩', '₿'];
const ARROW_SYMBOLS = ['→', '←', '↑', '↓', '↔', '⇒', '⇐', '⇔', '↗', '↘'];
const UNICODE_EXTRAS = ['°', '±', '∞', '©', '®', '™', '§', '¶', '†', '‡', '•', '✓', '✕', '★'];

const CODE_LANGUAGES = ['python', 'java', 'c', 'cpp', 'javascript', 'sql', 'html', 'css'] as const;

export function RichTextEditor({
  label,
  value,
  onChange,
  placeholder = 'Write formatted content, equations, tables, or code...',
  autosaveKey,
  compact = false,
  minHeight = '140px',
  onCollapse,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const editorWrapperRef = useRef<HTMLDivElement | null>(null);
  const selectedImgRef = useRef<HTMLImageElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [selectedImgRect, setSelectedImgRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [toolbarMode, setToolbarMode] = useState<'hidden' | 'basic' | 'full'>(
    compact ? 'hidden' : 'full'
  );
  const [fullScreen, setFullScreen] = useState(false);
  const [sourceMode, setSourceMode] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Undo / Redo history stack
  const historyRef = useRef<string[]>([value || '']);
  const historyIndexRef = useRef<number>(0);

  // Format Painter state
  const [painterStyle, setPainterStyle] = useState<{
    fontWeight?: string;
    fontStyle?: string;
    textDecoration?: string;
    color?: string;
    backgroundColor?: string;
    fontFamily?: string;
    fontSize?: string;
  } | null>(null);

  // Active sub-panels / modals
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');

  const [activePopover, setActivePopover] = useState<
    null | 'math' | 'chars' | 'table' | 'code' | 'link' | 'image' | 'video' | 'audio' | 'file'
  >(null);

  const [latexInput, setLatexInput] = useState('\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [codeLang, setCodeLang] = useState<string>('python');
  const [codeSnippet, setCodeSnippet] = useState('def solve():\n    return 42');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaAlt, setMediaAlt] = useState('');
  const [blockBgColor, setBlockBgColor] = useState('#ffffff');
  const [lastAutosaved, setLastAutosaved] = useState<string | null>(null);

  // Sync external value changes into contentEditable when not actively overwriting
  useEffect(() => {
    if (!sourceMode && editorRef.current && editorRef.current.innerHTML !== (value || '')) {
      editorRef.current.innerHTML = value || '';
    }
  }, [value, sourceMode]);

  // Auto-Save draft to localStorage
  useEffect(() => {
    if (!autosaveKey) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(`lms_rte_draft_${autosaveKey}`, value || '');
        setLastAutosaved(new Date().toLocaleTimeString());
      } catch {
        // ignore storage limit
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [value, autosaveKey]);

  const commitChange = useCallback(
    (nextHtml: string) => {
      const sanitized = sanitizeRichHtml(nextHtml);
      onChange(sanitized);
      const stack = historyRef.current;
      if (stack[historyIndexRef.current] !== sanitized) {
        const sliced = stack.slice(0, historyIndexRef.current + 1);
        sliced.push(sanitized);
        if (sliced.length > 50) sliced.shift();
        historyRef.current = sliced;
        historyIndexRef.current = sliced.length - 1;
      }
    },
    [onChange]
  );

  const syncFromDom = useCallback(() => {
    if (editorRef.current) {
      commitChange(editorRef.current.innerHTML);
    }
  }, [commitChange]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    editorRef.current?.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const exec = (cmd: string, val?: string) => {
    restoreSelection();
    document.execCommand(cmd, false, val);
    syncFromDom();
  };

  const insertHtmlAtCursor = (html: string) => {
    restoreSelection();
    document.execCommand('insertHTML', false, html);
    syncFromDom();
  };

  const handleUndo = () => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1;
      const prev = historyRef.current[historyIndexRef.current];
      if (editorRef.current) editorRef.current.innerHTML = prev;
      onChange(prev);
    }
  };

  const handleRedo = () => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      const next = historyRef.current[historyIndexRef.current];
      if (editorRef.current) editorRef.current.innerHTML = next;
      onChange(next);
    }
  };

  const applyInlineSpanStyle = (cssProps: Record<string, string>) => {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;
    const span = document.createElement('span');
    Object.assign(span.style, cssProps);
    span.appendChild(range.extractContents());
    range.insertNode(span);
    syncFromDom();
  };

  const handleTextCase = (mode: 'upper' | 'lower' | 'title' | 'sentence') => {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const text = sel.toString();
    if (!text) return;
    let transformed = text;
    if (mode === 'upper') transformed = text.toUpperCase();
    if (mode === 'lower') transformed = text.toLowerCase();
    if (mode === 'title') {
      transformed = text.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    }
    if (mode === 'sentence') {
      transformed = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
    }
    document.execCommand('insertText', false, transformed);
    syncFromDom();
  };

  const handleParagraphStyle = (prop: 'lineHeight' | 'marginBottom', val: string) => {
    restoreSelection();
    const sel = window.getSelection();
    const anchor = sel?.anchorNode;
    const el = (anchor?.nodeType === Node.TEXT_NODE ? anchor.parentElement : (anchor as HTMLElement))?.closest(
      'p, div, li, blockquote'
    ) as HTMLElement | null;
    if (el && el !== editorRef.current) {
      el.style[prop] = val;
      syncFromDom();
    } else if (editorRef.current) {
      editorRef.current.style[prop] = val;
      syncFromDom();
    }
  };

  const handleFormatPainter = () => {
    if (painterStyle) {
      applyInlineSpanStyle(painterStyle as Record<string, string>);
      setPainterStyle(null);
      return;
    }
    const sel = window.getSelection();
    const anchor = sel?.anchorNode;
    const el = anchor?.nodeType === Node.TEXT_NODE ? anchor.parentElement : (anchor as HTMLElement | null);
    if (el) {
      const cs = window.getComputedStyle(el);
      setPainterStyle({
        fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle,
        textDecoration: cs.textDecorationLine,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
      });
    }
  };

  const handleClipboardAction = async (action: 'copy' | 'cut' | 'paste') => {
    restoreSelection();
    if (action === 'copy') {
      const sel = window.getSelection()?.toString() || '';
      if (sel) await navigator.clipboard?.writeText(sel).catch(() => document.execCommand('copy'));
    } else if (action === 'cut') {
      const sel = window.getSelection()?.toString() || '';
      if (sel) {
        await navigator.clipboard?.writeText(sel).catch(() => undefined);
        document.execCommand('delete');
        syncFromDom();
      }
    } else if (action === 'paste') {
      try {
        const text = await navigator.clipboard.readText();
        document.execCommand('insertText', false, text);
        syncFromDom();
      } catch {
        document.execCommand('paste');
      }
    }
  };

  const handleFindReplace = (replaceAll: boolean) => {
    if (!findText) return;
    if (replaceAll) {
      const next = (value || '').split(findText).join(replaceText);
      if (editorRef.current) editorRef.current.innerHTML = next;
      commitChange(next);
    } else {
      const next = (value || '').replace(findText, replaceText);
      if (editorRef.current) editorRef.current.innerHTML = next;
      commitChange(next);
    }
  };

  const insertLatexFormula = (latex: string) => {
    let rendered = '';
    try {
      rendered = katex.renderToString(latex, { throwOnError: false });
    } catch {
      rendered = latex;
    }
    insertHtmlAtCursor(`<span class="lms-equation" data-latex="${latex.replace(/"/g, '&quot;')}">${rendered}</span>&nbsp;`);
    setActivePopover(null);
  };

  const insertTable = () => {
    const r = Math.min(12, Math.max(1, tableRows));
    const c = Math.min(10, Math.max(1, tableCols));
    let rowsHtml = '<thead><tr>';
    for (let j = 0; j < c; j++) rowsHtml += `<th>Header ${j + 1}</th>`;
    rowsHtml += '</tr></thead><tbody>';
    for (let i = 1; i < r; i++) {
      rowsHtml += '<tr>';
      for (let j = 0; j < c; j++) rowsHtml += '<td>Cell</td>';
      rowsHtml += '</tr>';
    }
    rowsHtml += '</tbody>';
    insertHtmlAtCursor(`<table>${rowsHtml}</table><p></p>`);
    setActivePopover(null);
  };

  const insertCodeBlock = (langOverride?: string) => {
    const lang = langOverride || codeLang;
    const highlighted = highlightCodeToHtml(codeSnippet, lang);
    insertHtmlAtCursor(
      `<pre data-language="${lang}"><code class="language-${lang}">${highlighted}</code></pre><p></p>`
    );
    setActivePopover(null);
  };

  const refreshSelectedImageOverlay = useCallback(() => {
    const img = selectedImgRef.current;
    const wrapper = editorWrapperRef.current;
    if (!img || !wrapper || !wrapper.contains(img)) {
      selectedImgRef.current = null;
      setSelectedImgRect(null);
      return;
    }
    const imgRect = img.getBoundingClientRect();
    const wrapRect = wrapper.getBoundingClientRect();
    setSelectedImgRect({
      top: imgRect.top - wrapRect.top,
      left: imgRect.left - wrapRect.left,
      width: Math.round(imgRect.width),
      height: Math.round(imgRect.height),
    });
  }, []);

  const selectImageElement = useCallback(
    (img: HTMLImageElement | null) => {
      selectedImgRef.current = img;
      if (!img) {
        setSelectedImgRect(null);
        return;
      }
      requestAnimationFrame(() => refreshSelectedImageOverlay());
    },
    [refreshSelectedImageOverlay]
  );

  const insertImageSrc = useCallback(
    (src: string, altText = 'image') => {
      const safeAlt = altText.replace(/"/g, '&quot;');
      const markerId = `lms-img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      restoreSelection();
      document.execCommand(
        'insertHTML',
        false,
        `<img data-lms-img="${markerId}" src="${src}" alt="${safeAlt}" style="width: 320px; max-width: 100%; height: auto;" />`
      );
      const inserted = editorRef.current?.querySelector(`img[data-lms-img="${markerId}"]`) as HTMLImageElement | null;
      if (inserted) {
        inserted.removeAttribute('data-lms-img');
        inserted.addEventListener('load', () => refreshSelectedImageOverlay(), { once: true });
        selectImageElement(inserted);
      }
      syncFromDom();
    },
    [refreshSelectedImageOverlay, selectImageElement]
  );

  const startImageResize = (
    e: React.PointerEvent<HTMLButtonElement>,
    direction: 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const img = selectedImgRef.current;
    const editor = editorRef.current;
    if (!img || !editor) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const rect = img.getBoundingClientRect();
    const startWidth = rect.width;
    const startHeight = rect.height;
    const aspectRatio = startHeight > 0 ? startWidth / startHeight : 1;
    const maxWidth = Math.max(120, editor.clientWidth - 24);
    const maxHeight = 900;
    const hasCustomHeight = Boolean(img.style.height && img.style.height !== 'auto');

    const signX = direction.includes('w') ? -1 : direction.includes('e') ? 1 : 0;
    const signY = direction.includes('n') ? -1 : direction.includes('s') ? 1 : 0;

    const onMove = (moveEvt: PointerEvent) => {
      const dx = (moveEvt.clientX - startX) * signX;
      const dy = (moveEvt.clientY - startY) * signY;

      if (direction === 'e' || direction === 'w') {
        const nextWidth = Math.round(Math.max(40, Math.min(maxWidth, startWidth + dx)));
        img.style.width = `${nextWidth}px`;
        img.style.maxWidth = '100%';
        img.style.height = hasCustomHeight ? `${Math.round(startHeight)}px` : 'auto';
      } else if (direction === 'n' || direction === 's') {
        const nextHeight = Math.round(Math.max(40, Math.min(maxHeight, startHeight + dy)));
        img.style.width = `${Math.round(startWidth)}px`;
        img.style.maxWidth = '100%';
        img.style.height = `${nextHeight}px`;
      } else if (moveEvt.shiftKey) {
        const nextWidth = Math.round(Math.max(40, Math.min(maxWidth, startWidth + dx)));
        const nextHeight = Math.round(Math.max(40, Math.min(maxHeight, startHeight + dy)));
        img.style.width = `${nextWidth}px`;
        img.style.maxWidth = '100%';
        img.style.height = `${nextHeight}px`;
      } else {
        let nextWidth =
          Math.abs(dx) >= Math.abs(dy)
            ? startWidth + dx
            : (startHeight + dy) * aspectRatio;
        nextWidth = Math.round(Math.max(40, Math.min(maxWidth, nextWidth)));
        img.style.width = `${nextWidth}px`;
        img.style.maxWidth = '100%';
        img.style.height = 'auto';
      }

      refreshSelectedImageOverlay();
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      syncFromDom();
      refreshSelectedImageOverlay();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const applySelectedImagePreset = (percent: number) => {
    const img = selectedImgRef.current;
    const editor = editorRef.current;
    if (!img || !editor) return;
    const targetPx = Math.round(Math.max(48, ((editor.clientWidth - 24) * percent) / 100));
    img.style.width = `${targetPx}px`;
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    syncFromDom();
    refreshSelectedImageOverlay();
  };

  const removeSelectedImage = () => {
    const img = selectedImgRef.current;
    if (!img) return;
    img.remove();
    selectImageElement(null);
    syncFromDom();
  };

  const handleLocalMediaFile = (file: File, kind: 'image' | 'video' | 'audio' | 'file') => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (kind === 'image') {
        insertImageSrc(dataUrl, file.name);
      } else if (kind === 'video') {
        insertHtmlAtCursor(`<video controls src="${dataUrl}" style="max-width:100%;"></video>`);
      } else if (kind === 'audio') {
        insertHtmlAtCursor(`<audio controls src="${dataUrl}"></audio>`);
      } else {
        insertHtmlAtCursor(`<a href="${dataUrl}" download="${file.name}">📎 ${file.name}</a>`);
      }
      setActivePopover(null);
    };
    reader.readAsDataURL(file);
  };

  const plainText = useMemo(() => stripHtmlToText(value || ''), [value]);
  const wordCount = useMemo(() => (plainText ? plainText.split(/\s+/).filter(Boolean).length : 0), [plainText]);
  const charCount = plainText.length;

  const latexPreviewHtml = useMemo(() => {
    try {
      return katex.renderToString(latexInput, { throwOnError: false, displayMode: true });
    } catch {
      return latexInput;
    }
  }, [latexInput]);

  const btnCls =
    'p-1.5 rounded-lg text-slate-600 hover:bg-violet-100 hover:text-violet-800 transition-colors cursor-pointer inline-flex items-center justify-center';

  return (
    <div
      className={`rounded-xl border border-slate-300 bg-white overflow-hidden transition-all ${
        fullScreen ? 'fixed inset-3 z-50 flex flex-col shadow-2xl' : ''
      }`}
    >
      {/* Header Bar */}
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {label && <span className="text-xs font-bold text-[#0F1E3D]">{label}</span>}

          {toolbarMode === 'hidden' ? (
            <button
              type="button"
              onClick={() => setToolbarMode('basic')}
              className="text-[11px] font-semibold text-violet-700 hover:bg-violet-100/70 px-2 py-0.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" /> Rich Toolbar
            </button>
          ) : (
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setToolbarMode('basic')}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  toolbarMode === 'basic'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Basic
              </button>
              <button
                type="button"
                onClick={() => setToolbarMode('full')}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  toolbarMode === 'full'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                74 Tools
              </button>
              <button
                type="button"
                onClick={() => setToolbarMode('hidden')}
                className="px-2 py-0.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors inline-flex items-center gap-0.5"
              >
                <ChevronUp className="w-3 h-3" /> Hide
              </button>
            </div>
          )}

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="text-[11px] font-semibold text-slate-600 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" /> Hide Editor
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          {lastAutosaved && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Save className="w-3 h-3" /> Auto-saved {lastAutosaved}
            </span>
          )}
          <span>{wordCount} words • {charCount} chars</span>
        </div>
      </div>

      {/* Essential Compact Row */}
      {toolbarMode !== 'hidden' && (
      <div className="px-2 py-1.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-0.5">
        <button type="button" title="Bold (Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')} className={btnCls}><Bold className="w-3.5 h-3.5" /></button>
        <button type="button" title="Italic (Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')} className={btnCls}><Italic className="w-3.5 h-3.5" /></button>
        <button type="button" title="Underline (Ctrl+U)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')} className={btnCls}><Underline className="w-3.5 h-3.5" /></button>
        <button type="button" title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('strikeThrough')} className={btnCls}><Strikethrough className="w-3.5 h-3.5" /></button>
        <button type="button" title="Subscript" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('subscript')} className={btnCls}><Subscript className="w-3.5 h-3.5" /></button>
        <button type="button" title="Superscript" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('superscript')} className={btnCls}><Superscript className="w-3.5 h-3.5" /></button>
        <button type="button" title="Clear / Remove Formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('removeFormat')} className={btnCls}><Eraser className="w-3.5 h-3.5" /></button>
        <button
          type="button"
          title={painterStyle ? 'Apply Copied Format to Selection' : 'Format Painter'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleFormatPainter}
          className={`${btnCls} ${painterStyle ? 'bg-amber-100 text-amber-800' : ''}`}
        >
          <Paintbrush className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-slate-300 mx-1" />

        <button type="button" title="Equation & Math/Chem/Physics Editor" onClick={() => setActivePopover('math')} className={btnCls}><Sigma className="w-3.5 h-3.5" /></button>
        <button type="button" title="Special Characters" onClick={() => setActivePopover('chars')} className={btnCls}><Omega className="w-3.5 h-3.5" /></button>
        <button type="button" title="Insert Code Block" onClick={() => setActivePopover('code')} className={btnCls}><FileCode2 className="w-3.5 h-3.5" /></button>
        <button type="button" title="Inline Code" onMouseDown={(e) => e.preventDefault()} onClick={() => {
          const sel = window.getSelection()?.toString() || 'code';
          insertHtmlAtCursor(`<code>${sel}</code>`);
        }} className={btnCls}><Code className="w-3.5 h-3.5" /></button>
        <button type="button" title="Insert Image" onClick={() => setActivePopover('image')} className={btnCls}><ImageIcon className="w-3.5 h-3.5" /></button>
        <button type="button" title="Insert Table" onClick={() => setActivePopover('table')} className={btnCls}><TableIcon className="w-3.5 h-3.5" /></button>

        <span className="w-px h-4 bg-slate-300 mx-1" />

        <button type="button" title="Undo (Ctrl+Z)" onClick={handleUndo} className={btnCls}><Undo2 className="w-3.5 h-3.5" /></button>
        <button type="button" title="Redo (Ctrl+Y)" onClick={handleRedo} className={btnCls}><Redo2 className="w-3.5 h-3.5" /></button>
        <button type="button" title="Preview" onClick={() => setPreviewOpen(true)} className={btnCls}><Eye className="w-3.5 h-3.5" /></button>
        <button type="button" title="HTML Source View" onClick={() => setSourceMode((s) => !s)} className={`${btnCls} ${sourceMode ? 'bg-violet-100 text-violet-800' : ''}`}><FileCode className="w-3.5 h-3.5" /></button>
        <button type="button" title="Full-Screen Editor" onClick={() => setFullScreen((f) => !f)} className={btnCls}>
          {fullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
      )}

      {/* Extended Full Toolbar Groups (Font, Paragraph, Insert Elements, Editing, Code Shortcuts, Find/Replace) */}
      {toolbarMode === 'full' && (
        <div className="px-2 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1 text-xs">
          {/* Font Family & Size */}
          <div className="inline-flex items-center gap-1">
            <Type className="w-3.5 h-3.5 text-slate-400" />
            <select
              title="Font Family"
              onChange={(e) => applyInlineSpanStyle({ fontFamily: e.target.value })}
              className="border border-slate-300 rounded px-1.5 py-0.5 text-[11px] bg-white"
            >
              <option value="">Font Family</option>
              {FONT_FAMILIES.map((f) => (
                <option key={f} value={f}>{f.split(',')[0]}</option>
              ))}
            </select>
            <select
              title="Font Size"
              onChange={(e) => applyInlineSpanStyle({ fontSize: e.target.value })}
              className="border border-slate-300 rounded px-1.5 py-0.5 text-[11px] bg-white"
            >
              <option value="">Size</option>
              {FONT_SIZES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Font Color, Text Highlight, Block Background, Text Case */}
          <label title="Font Color" className={`${btnCls} gap-0.5`}>
            <Palette className="w-3.5 h-3.5" />
            <input type="color" className="w-3.5 h-3.5 p-0 border-0 cursor-pointer" onChange={(e) => exec('foreColor', e.target.value)} />
          </label>
          <label title="Text Highlight Color" className={`${btnCls} gap-0.5`}>
            <Highlighter className="w-3.5 h-3.5" />
            <input type="color" defaultValue="#fef08a" className="w-3.5 h-3.5 p-0 border-0 cursor-pointer" onChange={(e) => exec('hiliteColor', e.target.value)} />
          </label>
          <label title="Editor Background Color" className={`${btnCls} gap-0.5`}>
            <PaintBucket className="w-3.5 h-3.5" />
            <input type="color" value={blockBgColor} className="w-3.5 h-3.5 p-0 border-0 cursor-pointer" onChange={(e) => setBlockBgColor(e.target.value)} />
          </label>
          <div className="inline-flex items-center gap-0.5" title="Change Text Case">
            <CaseSensitive className="w-3.5 h-3.5 text-slate-500" />
            <select
              onChange={(e) => {
                if (e.target.value) handleTextCase(e.target.value as 'upper' | 'lower' | 'title' | 'sentence');
                e.target.value = '';
              }}
              className="border border-slate-300 rounded px-1 py-0.5 text-[11px] bg-white"
            >
              <option value="">Case</option>
              <option value="upper">UPPERCASE</option>
              <option value="lower">lowercase</option>
              <option value="title">Title Case</option>
              <option value="sentence">Sentence case</option>
            </select>
          </div>

          <span className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Paragraph Formatting */}
          <button type="button" title="Align Left" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyLeft')} className={btnCls}><AlignLeft className="w-3.5 h-3.5" /></button>
          <button type="button" title="Align Center" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyCenter')} className={btnCls}><AlignCenter className="w-3.5 h-3.5" /></button>
          <button type="button" title="Align Right" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyRight')} className={btnCls}><AlignRight className="w-3.5 h-3.5" /></button>
          <button type="button" title="Justify" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyFull')} className={btnCls}><AlignJustify className="w-3.5 h-3.5" /></button>
          <button type="button" title="Bullet List" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')} className={btnCls}><List className="w-3.5 h-3.5" /></button>
          <button type="button" title="Numbered List" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertOrderedList')} className={btnCls}><ListOrdered className="w-3.5 h-3.5" /></button>
          <button type="button" title="Increase Indent" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('indent')} className={btnCls}><Indent className="w-3.5 h-3.5" /></button>
          <button type="button" title="Decrease Indent" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('outdent')} className={btnCls}><Outdent className="w-3.5 h-3.5" /></button>
          <button type="button" title="Blockquote" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('formatBlock', 'blockquote')} className={btnCls}><Quote className="w-3.5 h-3.5" /></button>

          <select
            title="Line Spacing"
            onChange={(e) => e.target.value && handleParagraphStyle('lineHeight', e.target.value)}
            className="border border-slate-300 rounded px-1 py-0.5 text-[11px] bg-white"
          >
            <option value="">Line Sp.</option>
            {LINE_SPACINGS.map((ls) => <option key={ls} value={ls}>{ls}</option>)}
          </select>
          <select
            title="Paragraph Spacing"
            onChange={(e) => e.target.value && handleParagraphStyle('marginBottom', e.target.value)}
            className="border border-slate-300 rounded px-1 py-0.5 text-[11px] bg-white"
          >
            <option value="">Para Sp.</option>
            {PARAGRAPH_SPACINGS.map((ps) => <option key={ps} value={ps}>{ps}</option>)}
          </select>

          <span className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Insert Elements */}
          <button type="button" title="Insert Link" onClick={() => setActivePopover('link')} className={btnCls}><LinkIcon className="w-3.5 h-3.5" /></button>
          <button type="button" title="Insert Video" onClick={() => setActivePopover('video')} className={btnCls}><Video className="w-3.5 h-3.5" /></button>
          <button type="button" title="Insert Audio" onClick={() => setActivePopover('audio')} className={btnCls}><Volume2 className="w-3.5 h-3.5" /></button>
          <button type="button" title="Insert File" onClick={() => setActivePopover('file')} className={btnCls}><Paperclip className="w-3.5 h-3.5" /></button>
          <button type="button" title="Insert Horizontal Line" onMouseDown={(e) => e.preventDefault()} onClick={() => insertHtmlAtCursor('<hr />')} className={btnCls}><Minus className="w-3.5 h-3.5" /></button>
          <button type="button" title="Insert Page Break" onMouseDown={(e) => e.preventDefault()} onClick={() => insertHtmlAtCursor('<div data-page-break="true" style="border-top:2px dashed #94a3b8;margin:12px 0;text-align:center;font-size:10px;color:#64748b;page-break-after:always;">Page Break</div>')} className={btnCls}><SeparatorHorizontal className="w-3.5 h-3.5" /></button>

          <span className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Editing Controls & Shortcuts */}
          <button type="button" title="Select All (Ctrl+A)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('selectAll')} className={btnCls}><CheckSquare className="w-3.5 h-3.5" /></button>
          <button type="button" title="Find and Replace (Ctrl+F)" onClick={() => setFindOpen((f) => !f)} className={btnCls}><Search className="w-3.5 h-3.5" /></button>
          <button type="button" title="Copy" onClick={() => void handleClipboardAction('copy')} className={btnCls}><Copy className="w-3.5 h-3.5" /></button>
          <button type="button" title="Cut" onClick={() => void handleClipboardAction('cut')} className={btnCls}><Scissors className="w-3.5 h-3.5" /></button>
          <button type="button" title="Paste" onClick={() => void handleClipboardAction('paste')} className={btnCls}><ClipboardPaste className="w-3.5 h-3.5" /></button>
          <button type="button" title="Keyboard Shortcuts" onClick={() => setShortcutsOpen(true)} className={btnCls}><Keyboard className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Find & Replace Bar */}
      {findOpen && (
        <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-2 text-xs">
          <input value={findText} onChange={(e) => setFindText(e.target.value)} placeholder="Find..." className="px-2 py-1 rounded border border-amber-300 bg-white" />
          <input value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder="Replace with..." className="px-2 py-1 rounded border border-amber-300 bg-white" />
          <Button size="sm" variant="outline" onClick={() => handleFindReplace(false)}>Replace</Button>
          <Button size="sm" onClick={() => handleFindReplace(true)}>Replace All</Button>
        </div>
      )}

      {/* Main Editable Area / HTML Source View */}
      {sourceMode ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => commitChange(value)}
          className="w-full p-3 font-mono text-xs bg-slate-900 text-emerald-200 focus:outline-none flex-1"
          style={{ minHeight: fullScreen ? '100%' : minHeight }}
        />
      ) : (
        <div
          ref={editorWrapperRef}
          className={`relative flex-1 flex flex-col ${
            isDragOver ? 'ring-2 ring-inset ring-violet-500 bg-violet-50/30' : ''
          }`}
        >
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder={placeholder}
            onInput={() => {
              syncFromDom();
              refreshSelectedImageOverlay();
            }}
            onScroll={refreshSelectedImageOverlay}
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (target?.tagName === 'IMG') {
                selectImageElement(target as HTMLImageElement);
              } else {
                selectImageElement(null);
              }
            }}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData?.items ?? []);
              const imageItem = items.find((item) => item.type.startsWith('image/'));
              const imageFile = imageItem?.getAsFile() || Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
              if (imageFile) {
                e.preventDefault();
                handleLocalMediaFile(imageFile, 'image');
              }
            }}
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
                e.preventDefault();
                setIsDragOver(true);
              }
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              setIsDragOver(false);
              const imageFiles = Array.from(e.dataTransfer?.files ?? []).filter((f) =>
                f.type.startsWith('image/')
              );
              if (imageFiles.length > 0) {
                e.preventDefault();
                imageFiles.forEach((f) => handleLocalMediaFile(f, 'image'));
              } else {
                requestAnimationFrame(() => {
                  syncFromDom();
                  refreshSelectedImageOverlay();
                });
              }
            }}
            onKeyUp={saveSelection}
            onMouseUp={() => {
              saveSelection();
              if (painterStyle) handleFormatPainter();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && selectedImgRef.current) {
                selectImageElement(null);
                return;
              }
              if ((e.key === 'Backspace' || e.key === 'Delete') && selectedImgRef.current) {
                e.preventDefault();
                removeSelectedImage();
                return;
              }
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                setFindOpen((f) => !f);
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                handleUndo();
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                handleRedo();
              } else if (e.key === 'Escape' && fullScreen) {
                setFullScreen(false);
              }
            }}
            className="p-3 text-sm text-slate-800 focus:outline-none overflow-y-auto flex-1 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 [&_img]:rounded-lg [&_img]:cursor-pointer [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_blockquote]:border-l-4 [&_blockquote]:border-violet-500 [&_blockquote]:pl-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:bg-[#0B1324] [&_pre]:text-slate-100 [&_pre]:p-3 [&_pre]:rounded-lg [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:rounded [&_pre_code]:bg-transparent"
            style={{ minHeight: fullScreen ? '100%' : minHeight, backgroundColor: blockBgColor }}
          />

          {/* Interactive Image Drag-Resize Overlay */}
          {selectedImgRect && (
            <div
              className="pointer-events-none absolute z-20 border-2 border-violet-600 rounded-lg shadow-sm"
              style={{
                top: selectedImgRect.top,
                left: selectedImgRect.left,
                width: selectedImgRect.width,
                height: selectedImgRect.height,
              }}
            >
              {/* Floating Quick-Size & Remove Bar */}
              <div
                className={`pointer-events-auto absolute left-1 flex items-center gap-1 rounded-lg bg-[#0F1E3D] text-white px-2 py-1 text-[10px] font-semibold shadow-lg whitespace-nowrap ${
                  selectedImgRect.top < 36 ? 'top-1.5' : '-top-9'
                }`}
              >
                <span className="text-violet-200 mr-1">
                  {selectedImgRect.width}×{selectedImgRect.height}px
                </span>
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applySelectedImagePreset(pct)}
                    className="px-1.5 py-0.5 rounded hover:bg-white/15 cursor-pointer"
                  >
                    {pct}%
                  </button>
                ))}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={removeSelectedImage}
                  title="Remove image"
                  className="ml-1 p-0.5 rounded text-rose-300 hover:bg-rose-600 hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>

              {/* 4 Corner Drag Handles */}
              <button
                type="button"
                aria-label="Resize image top-left"
                onPointerDown={(e) => startImageResize(e, 'nw')}
                className="pointer-events-auto absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-700 cursor-nwse-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image top-right"
                onPointerDown={(e) => startImageResize(e, 'ne')}
                className="pointer-events-auto absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-700 cursor-nesw-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image bottom-left"
                onPointerDown={(e) => startImageResize(e, 'sw')}
                className="pointer-events-auto absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-700 cursor-nesw-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image bottom-right"
                onPointerDown={(e) => startImageResize(e, 'se')}
                className="pointer-events-auto absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-700 cursor-nwse-resize shadow"
              />

              {/* 4 Side Edge Drag Handles (Top, Bottom, Left, Right) */}
              <button
                type="button"
                aria-label="Resize image top edge"
                onPointerDown={(e) => startImageResize(e, 'n')}
                className="pointer-events-auto absolute -top-1.5 left-1/2 -translate-x-1/2 w-6 h-2.5 rounded-full bg-violet-700 border border-white cursor-ns-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image bottom edge"
                onPointerDown={(e) => startImageResize(e, 's')}
                className="pointer-events-auto absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-6 h-2.5 rounded-full bg-violet-700 border border-white cursor-ns-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image left edge"
                onPointerDown={(e) => startImageResize(e, 'w')}
                className="pointer-events-auto absolute top-1/2 -left-1.5 -translate-y-1/2 w-2.5 h-6 rounded-full bg-violet-700 border border-white cursor-ew-resize shadow"
              />
              <button
                type="button"
                aria-label="Resize image right edge"
                onPointerDown={(e) => startImageResize(e, 'e')}
                className="pointer-events-auto absolute top-1/2 -right-1.5 -translate-y-1/2 w-2.5 h-6 rounded-full bg-violet-700 border border-white cursor-ew-resize shadow"
              />
            </div>
          )}
        </div>
      )}

      {/* Mathematical / Chemistry / Physics Equation Editor Modal */}
      <Modal open={activePopover === 'math'} onClose={() => setActivePopover(null)} title="Mathematical, Chemistry & Physics Equation Editor" maxWidth="max-w-2xl">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(MATH_TEMPLATES).map(([k, tpl]) => (
              <Button key={k} size="sm" variant="outline" onClick={() => setLatexInput(tpl.latex)}>
                {tpl.label}
              </Button>
            ))}
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500 mb-1">Quick Greek, Math, Chemistry & Physics Symbols</p>
            <div className="flex flex-wrap gap-1">
              {[...GREEK_SYMBOLS, ...MATH_SYMBOLS, ...PHYSICS_CHEM_SYMBOLS].map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setLatexInput((v) => `${v}${sym}`)}
                  className="px-2 py-1 rounded border border-slate-200 hover:bg-violet-50 text-sm cursor-pointer"
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">LaTeX Expression</label>
            <textarea rows={2} value={latexInput} onChange={(e) => setLatexInput(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-mono text-sm" />
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border text-center" dangerouslySetInnerHTML={{ __html: latexPreviewHtml }} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setActivePopover(null)}>Cancel</Button>
            <Button onClick={() => insertLatexFormula(latexInput)}>Insert Equation</Button>
          </div>
        </div>
      </Modal>

      {/* Special Characters Modal */}
      <Modal open={activePopover === 'chars'} onClose={() => setActivePopover(null)} title="Insert Special Characters" maxWidth="max-w-xl">
        <div className="space-y-4 text-sm">
          {[
            ['Unicode & Math Basics (° ± ∞ © ®)', UNICODE_EXTRAS],
            ['Currency Symbols', CURRENCY_SYMBOLS],
            ['Arrows', ARROW_SYMBOLS],
            ['Greek Symbols', GREEK_SYMBOLS],
            ['Mathematical Symbols', MATH_SYMBOLS],
          ].map(([groupTitle, list]) => (
            <div key={String(groupTitle)}>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">{String(groupTitle)}</p>
              <div className="flex flex-wrap gap-1.5">
                {(list as string[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      insertHtmlAtCursor(ch);
                      setActivePopover(null);
                    }}
                    className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-violet-50 hover:border-violet-400 font-medium cursor-pointer"
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Insert Table Modal */}
      <Modal open={activePopover === 'table'} onClose={() => setActivePopover(null)} title="Insert Table" maxWidth="max-w-sm">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Rows</label>
              <input type="number" min={1} max={12} value={tableRows} onChange={(e) => setTableRows(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Columns</label>
              <input type="number" min={1} max={10} value={tableCols} onChange={(e) => setTableCols(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setActivePopover(null)}>Cancel</Button>
            <Button onClick={insertTable}>Insert Table</Button>
          </div>
        </div>
      </Modal>

      {/* Insert Code Block Modal */}
      <Modal open={activePopover === 'code'} onClose={() => setActivePopover(null)} title="Insert Syntax-Highlighted Code Block" maxWidth="max-w-2xl">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {CODE_LANGUAGES.map((lang) => (
              <Button
                key={lang}
                size="sm"
                variant={codeLang === lang ? 'primary' : 'outline'}
                onClick={() => setCodeLang(lang)}
              >
                {lang.toUpperCase()}
              </Button>
            ))}
          </div>
          <textarea
            rows={7}
            value={codeSnippet}
            onChange={(e) => setCodeSnippet(e.target.value)}
            className="w-full p-3 rounded-xl bg-[#0B1324] text-emerald-200 font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setActivePopover(null)}>Cancel</Button>
            <Button onClick={() => insertCodeBlock()}>Insert Code Block</Button>
          </div>
        </div>
      </Modal>

      {/* Insert Link / Image / Video / Audio / File Modal */}
      <Modal
        open={activePopover === 'link' || activePopover === 'image' || activePopover === 'video' || activePopover === 'audio' || activePopover === 'file'}
        onClose={() => setActivePopover(null)}
        title={`Insert ${activePopover ? activePopover.toUpperCase() : ''}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">URL</label>
            <input value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 rounded-xl border text-sm" />
          </div>
          {(activePopover === 'link' || activePopover === 'image' || activePopover === 'file') && (
            <div>
              <label className="block text-xs font-semibold mb-1">{activePopover === 'image' ? 'Alt Text' : 'Display Label'}</label>
              <input value={activePopover === 'link' ? linkText : mediaAlt} onChange={(e) => activePopover === 'link' ? setLinkText(e.target.value) : setMediaAlt(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
          )}
          {activePopover !== 'link' && (
            <div>
              <label className="block text-xs font-semibold mb-1">Or Upload Local File</label>
              <input
                type="file"
                accept={activePopover === 'image' ? 'image/*' : activePopover === 'video' ? 'video/*' : activePopover === 'audio' ? 'audio/*' : '*'}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (
                    f &&
                    (activePopover === 'image' ||
                      activePopover === 'video' ||
                      activePopover === 'audio' ||
                      activePopover === 'file')
                  ) {
                    handleLocalMediaFile(f, activePopover);
                  }
                }}
                className="text-xs"
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setActivePopover(null)}>Cancel</Button>
            <Button
              onClick={() => {
                const url = mediaUrl || linkUrl;
                if (!url) return;
                if (activePopover === 'link') {
                  insertHtmlAtCursor(`<a href="${url}" target="_blank" rel="noopener noreferrer">${linkText || url}</a>`);
                } else if (activePopover === 'image') {
                  insertImageSrc(url, mediaAlt || 'image');
                } else if (activePopover === 'video') {
                  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
                  if (ytMatch) {
                    insertHtmlAtCursor(`<iframe width="560" height="315" src="https://www.youtube.com/embed/${ytMatch[1]}" frameborder="0" allowfullscreen></iframe>`);
                  } else {
                    insertHtmlAtCursor(`<video controls src="${url}" style="max-width:100%;"></video>`);
                  }
                } else if (activePopover === 'audio') {
                  insertHtmlAtCursor(`<audio controls src="${url}"></audio>`);
                } else if (activePopover === 'file') {
                  insertHtmlAtCursor(`<a href="${url}" target="_blank" rel="noopener noreferrer">📎 ${mediaAlt || 'Download File'}</a>`);
                }
                setMediaUrl('');
                setActivePopover(null);
              }}
            >
              Insert
            </Button>
          </div>
        </div>
      </Modal>

      {/* Preview Modal */}
      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Rich Content Preview" maxWidth="max-w-3xl">
        <RichTextContent html={value} />
      </Modal>

      {/* Keyboard Shortcuts Modal */}
      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard Shortcuts" maxWidth="max-w-md">
        <div className="space-y-2 text-xs text-slate-700">
          <div className="flex justify-between py-1 border-b"><span>Bold / Italic / Underline</span><code>Ctrl + B / I / U</code></div>
          <div className="flex justify-between py-1 border-b"><span>Undo / Redo</span><code>Ctrl + Z / Ctrl + Y</code></div>
          <div className="flex justify-between py-1 border-b"><span>Select All</span><code>Ctrl + A</code></div>
          <div className="flex justify-between py-1 border-b"><span>Find & Replace</span><code>Ctrl + F</code></div>
          <div className="flex justify-between py-1"><span>Exit Full-Screen</span><code>Esc</code></div>
        </div>
      </Modal>
    </div>
  );
}
