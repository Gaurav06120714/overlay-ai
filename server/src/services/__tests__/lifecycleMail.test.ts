import { describe, it, expect } from 'vitest';
import { render, MAILS } from '../lifecycleMail.service';

describe('lifecycle mails', () => {
  it('greets by first name, escapes it, and has a plain-text version with the button link', () => {
    for (const kind of Object.keys(MAILS) as (keyof typeof MAILS)[]) {
      const m = MAILS[kind]();
      const { html, text } = render(m, 'Ada <b>Lovelace</b>');
      expect(html).toContain('Hi Ada,');
      expect(html).not.toContain('<b>Lovelace');
      expect(m.subject.length).toBeGreaterThan(5);
      if (m.button) expect(text).toContain(m.button.href);
      expect(text).not.toMatch(/<[a-z]/); // no tags in the text part
    }
  });

  it('reads as a written letter: no image, banner or button-styled link, and lists what is new', () => {
    const { html, text } = render(MAILS.welcome(), 'Ada');
    expect(html).not.toMatch(/<img|<h1|<table|background:#2B45D4/);
    expect(html).toContain('The Overlay team');
    expect(text).toContain('What’s new in Overlay');
    expect(text).toMatch(/^- \S/m);
    expect(text).not.toContain('&amp;');
  });

  it('falls back to a plain greeting without a name', () => {
    expect(render(MAILS.welcome(), '').html).toContain('Hi,');
  });
});
