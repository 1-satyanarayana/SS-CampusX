import { describe, expect, it } from 'vitest';
import {
  highlightCodeToHtml,
  sanitizeRichHtml,
  stripHtmlToText,
} from '../../frontend/src/components/RichTextContent.js';

describe('Rich Text Editor Utilities & Sanitizer', () => {
  it('strips dangerous script tags while preserving clean formatting', () => {
    const dirty = '<p><strong>Hello</strong><script>alert(1)</script></p>';
    const cleaned = sanitizeRichHtml(dirty);
    expect(cleaned).toContain('<strong>Hello</strong>');
    expect(cleaned).not.toContain('<script>');
  });

  it('syntax-highlights SQL and Python code snippets safely', () => {
    const sqlOut = highlightCodeToHtml('SELECT * FROM students WHERE id = 1;', 'sql');
    expect(sqlOut).toContain('SELECT');
    expect(sqlOut).toContain('<span style=');

    const pyOut = highlightCodeToHtml('def solve(x):\n    return x + 1', 'python');
    expect(pyOut).toContain('def');
    expect(pyOut).toContain('return');
  });

  it('extracts plain text cleanly for word/character counts and empty checks', () => {
    expect(stripHtmlToText('<p>Hello <b>World</b>!</p>')).toBe('Hello World!');
    expect(stripHtmlToText('<p><br></p>')).toBe('');
  });
});
