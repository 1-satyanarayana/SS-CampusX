import React from 'react';

const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del',
  'sub', 'sup', 'blockquote', 'ul', 'ol', 'li', 'hr', 'a', 'img', 'table', 'thead',
  'tbody', 'tr', 'th', 'td', 'pre', 'code', 'video', 'audio', 'source', 'iframe',
  'h1', 'h2', 'h3', 'h4', 'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup',
  'msub', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd', 'annotation',
]);

const ALLOWED_ATTRS = new Set([
  'style', 'class', 'href', 'target', 'rel', 'src', 'alt', 'width', 'height',
  'controls', 'colspan', 'rowspan', 'border', 'data-latex', 'data-language',
  'data-page-break', 'allowfullscreen', 'frameborder',
]);

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('javascript:') || trimmed.startsWith('vbscript:') || trimmed.startsWith('data:text/html')) {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('data:video/') ||
    trimmed.startsWith('data:application/pdf') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('#')
  );
}

export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return rawHtml.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  }

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  function cleanNode(node: Node): void {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (!ALLOWED_TAGS.has(tag)) {
          // Preserve inner text/children safely except script/style/object
          if (['script', 'style', 'object', 'embed'].includes(tag)) {
            el.remove();
          } else {
            const frag = doc.createDocumentFragment();
            while (el.firstChild) frag.appendChild(el.firstChild);
            el.replaceWith(frag);
            cleanNode(node);
          }
          continue;
        }

        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) {
            el.removeAttribute(attr.name);
            continue;
          }
          if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value)) {
            el.removeAttribute(attr.name);
          }
        }

        if (tag === 'a') {
          el.setAttribute('rel', 'noopener noreferrer');
          if (!el.getAttribute('target')) el.setAttribute('target', '_blank');
        }
        if (tag === 'iframe') {
          const src = el.getAttribute('src') || '';
          const trustedEmbed =
            src.startsWith('https://www.youtube.com/embed/') ||
            src.startsWith('https://player.vimeo.com/video/');
          if (!trustedEmbed) {
            el.remove();
            continue;
          }
        }

        cleanNode(el);
      }
    }
  }

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

export function highlightCodeToHtml(code: string, language: string): string {
  const escaped = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const lang = language.toLowerCase();
  const keywordMap: Record<string, RegExp> = {
    sql: /\b(SELECT|FROM|WHERE|JOIN|INNER|LEFT|RIGHT|ON|GROUP BY|ORDER BY|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|AS|AND|OR|NOT|NULL|COUNT|SUM|AVG|DISTINCT|LIMIT)\b/gi,
    python: /\b(def|class|return|if|elif|else|for|while|import|from|as|try|except|with|yield|lambda|True|False|None|in|is|and|or|not|print)\b/g,
    javascript: /\b(const|let|var|function|return|if|else|for|while|switch|case|break|import|export|from|async|await|try|catch|class|new|true|false|null|undefined)\b/g,
    java: /\b(public|private|protected|class|static|void|int|double|boolean|String|return|if|else|for|while|new|import|try|catch|true|false|null)\b/g,
    c: /\b(int|char|float|double|void|return|if|else|for|while|struct|include|define|printf|scanf|NULL)\b/g,
    cpp: /\b(int|char|float|double|void|auto|const|return|if|else|for|while|class|struct|namespace|using|std|cout|cin|vector|string|nullptr)\b/g,
    html: /(&lt;\/?[a-zA-Z0-9-]+|&gt;)/g,
    css: /([a-z-]+)(?=\s*:)/g,
  };

  let out = escaped
    .replace(/(["'`])(?:\\.|(?!\1).)*?\1/g, '<span style="color:#a7f3d0">$&</span>')
    .replace(/(\/\/.*$|#.*$|--.*$)/gm, '<span style="color:#94a3b8;font-style:italic">$&</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span style="color:#fcd34d">$1</span>');

  const kwRegex = keywordMap[lang] || keywordMap.javascript;
  out = out.replace(kwRegex, '<span style="color:#c4b5fd;font-weight:600">$&</span>');
  return out;
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return html
      .replace(/<\/(p|div|li|h\d|tr)>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

export function RichTextContent({
  html,
  className = '',
}: {
  html?: string | null;
  className?: string;
}) {
  if (!html) return null;
  const safe = sanitizeRichHtml(html);
  return (
    <div
      className={`lms-rich-content max-w-none text-slate-800 leading-relaxed [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_blockquote]:border-l-4 [&_blockquote]:border-violet-500 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-600 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-violet-700 [&_a]:underline [&_img]:max-w-full [&_img]:rounded-lg [&_pre]:bg-[#0B1324] [&_pre]:text-slate-100 [&_pre]:p-3 [&_pre]:rounded-xl [&_pre]:overflow-x-auto [&_pre]:font-mono [&_pre]:text-xs [&_code]:bg-slate-100 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:font-mono [&_code]:text-xs [&_pre_code]:bg-transparent [&_pre_code]:p-0 ${className}`}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
