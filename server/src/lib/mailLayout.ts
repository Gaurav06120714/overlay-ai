// The layout every Overlay mail uses. A mail is written like a letter: greeting, a few short paragraphs, an
// optional list (e.g. what's new), one text link, a sign-off. No banner, logo box, coloured button or image, so it
// reads as a written note in every mail app, not as a picture. Inline styles only (mail apps drop <style>).

export const SITE = 'https://overlayai.dev';
export const LINK = 'color:#2B45D4';

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Mail {
  subject: string;
  preview?: string; // the grey line mail apps show after the subject
  paragraphs: string[];
  list?: { title: string; items: string[] };
  button?: { label: string; href: string };
  footnote?: string;
}

const P = 'margin:0 0 14px;font-size:15px;line-height:1.6;color:#1F2430';

export function render(m: Mail, name: string): { html: string; text: string } {
  const hi = name ? `Hi ${esc(name.split(' ')[0])},` : 'Hi,';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 16px;background:#ffffff;font-family:-apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif;color:#1F2430">
${m.preview ? `<div style="display:none;max-height:0;overflow:hidden">${esc(m.preview)}</div>` : ''}
<div style="max-width:560px">
<p style="${P}">${hi}</p>
${m.paragraphs.map((p) => `<p style="${P}">${p}</p>`).join('\n')}
${m.list ? `<p style="margin:20px 0 6px;font-size:15px;line-height:1.6;color:#1F2430"><b>${esc(m.list.title)}</b></p>
<ul style="margin:0 0 14px;padding-left:20px">${m.list.items.map((i) => `<li style="margin:0 0 8px;font-size:15px;line-height:1.55;color:#1F2430">${i}</li>`).join('')}</ul>` : ''}
${m.button ? `<p style="${P}"><a href="${m.button.href}" style="${LINK}">${esc(m.button.label)} →</a></p>` : ''}
<p style="${P}">Thanks,<br>The Overlay team</p>
<p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #E6E8EC;font-size:12.5px;line-height:1.5;color:#6B7180">${m.footnote ? `${m.footnote}<br>` : ''}Just reply to reach a real person. <a href="${SITE}" style="color:#6B7180">overlayai.dev</a></p>
</div></body></html>`;
  // A link whose text is its own address is written once in the text part.
  const strip = (s: string) => s
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g, (_m, href: string, label: string) => (label.replace(/&amp;/g, '&') === href ? href : `${label} (${href})`))
    .replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const text = [
    hi, '',
    ...m.paragraphs.flatMap((p) => [strip(p), '']),
    ...(m.list ? [m.list.title, ...m.list.items.map((i) => `- ${strip(i)}`), ''] : []),
    ...(m.button ? [`${m.button.label}: ${m.button.href}`, ''] : []),
    'Thanks,', 'The Overlay team', '',
    ...(m.footnote ? [strip(m.footnote)] : []),
    `Just reply to reach a real person. ${SITE}`,
  ].join('\n');
  return { html, text };
}
