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

  it('falls back to a plain greeting without a name', () => {
    expect(render(MAILS.welcome(), '').html).toContain('Hi,');
  });
});
