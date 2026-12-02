import { describe, it, expect } from 'vitest';
import { sanitizeStatement } from '../services/statement.service';

describe('sanitizeStatement (XSS payloads)', () => {
  it('strips script tags entirely', () => {
    expect(sanitizeStatement('<p>ok</p><script>alert(1)</script>')).toBe('<p>ok</p>');
  });

  it('strips inline event handlers', () => {
    const out = sanitizeStatement('<img src="https://x/y.png" onerror="alert(1)"><p onclick="evil()">hi</p>');
    expect(out).toContain('https://x/y.png');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('alert(1)');
  });

  it('neutralizes javascript: hrefs', () => {
    const out = sanitizeStatement('<a href="javascript:alert(1)">click</a>');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('href=');
    expect(out).toContain('click');
  });

  it('strips iframes and svg onload vectors', () => {
    expect(sanitizeStatement('<iframe src="https://evil.example"></iframe>text')).toBe('text');
    const out = sanitizeStatement('<svg onload="alert(1)"><circle r="1"></circle></svg>');
    expect(out).not.toMatch(/<svg|onload|<circle/);
  });

  it('drops style tags and event-handler variants with unquoted values', () => {
    expect(sanitizeStatement('<style>body{}</style><p onmouseover=alert(1)>x</p>')).toBe('<p>x</p>');
  });
});

describe('sanitizeStatement (benign content preserved)', () => {
  it('keeps headings, lists, code, emphasis, blockquote, pre', () => {
    const html = '<h2>Title</h2><ul><li>a</li></ul><pre><code>x=1</code></pre><em>e</em><strong>s</strong><blockquote>q</blockquote><hr />';
    expect(sanitizeStatement(html)).toBe(html);
  });

  it('keeps tables', () => {
    const html = '<table><thead><tr><th>k</th></tr></thead><tbody><tr><td>v</td></tr></tbody></table>';
    expect(sanitizeStatement(html)).toBe(html);
  });

  it('hardens anchors while keeping href and text', () => {
    const out = sanitizeStatement('<a href="https://leetcode.com">link</a>');
    expect(out).toContain('href="https://leetcode.com"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
    expect(out).toContain('target="_blank"');
  });

  it('keeps https images with alt but drops non-https image sources', () => {
    expect(sanitizeStatement('<img src="https://assets.example/a.png" alt="pic">'))
      .toBe('<img src="https://assets.example/a.png" alt="pic" />');
    expect(sanitizeStatement('<img src="http://assets.example/a.png" alt="pic">')).not.toContain('src=');
  });

  it('keeps text content of disallowed tags (sup/sub)', () => {
    expect(sanitizeStatement('2<sup>10</sup> = 1024')).toContain('2');
    expect(sanitizeStatement('2<sup>10</sup> = 1024')).toContain('= 1024');
  });

  it('trims surrounding whitespace', () => {
    expect(sanitizeStatement('   <p>hi</p>   ')).toBe('<p>hi</p>');
  });
});
