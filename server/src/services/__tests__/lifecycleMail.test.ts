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

  it('is a centred card with no images, a title and a button, and lists what is new', () => {
    const { html, text } = render(MAILS.welcome(), 'Ada');
    expect(html).not.toMatch(/<img/);
    expect(html).toContain('align="center"');
    expect(html).toContain('<h1');
    expect(html).toContain(`href="${MAILS.welcome().button!.href}"`);
    expect(html).toContain('The Overlay team');
    expect(text).toContain('What’s new in Overlay');
    expect(text).toMatch(/^- \S/m);
    expect(text).not.toContain('&amp;');
  });

  it('puts details rows, then the button, then closing lines in the text part', () => {
    const { html, text } = render({ subject: 's', paragraphs: ['p'], details: [['Device', 'Chrome <x>']], button: { label: 'Go', href: 'https://a.b/?x=1&y=2' }, closing: ['bye'] }, '');
    expect(html).toContain('Chrome &lt;x&gt;');
    expect(html).toContain('href="https://a.b/?x=1&amp;y=2"');
    expect(text).toMatch(/Device: Chrome <x>\n\nGo: https:\/\/a\.b\/\?x=1&y=2\n\nbye/);
  });

  it('falls back to a plain greeting without a name', () => {
    expect(render(MAILS.welcome(), '').html).toContain('Hi,');
  });
});
