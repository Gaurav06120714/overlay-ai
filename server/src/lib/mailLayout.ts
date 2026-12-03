// The layout every Overlay mail uses, modelled on Google / OpenAI / Neon account mail: a centred white card on a
// light grey page (so there is no lopsided empty space in wide mail apps), a text wordmark, a title, short
// paragraphs, an optional details box (sign-in device/time), an optional "what's new" callout, one button, a
// sign-off, and a small grey footer outside the card. No images (mail apps block them), inline styles only.

export const SITE = 'https://overlayai.dev';
export const LINK = 'color:#2B45D4';

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Mail {
  subject: string;
  title?: string; // big heading in the card; defaults to the subject
  preview?: string; // the grey line mail apps show after the subject
  paragraphs: string[];
  details?: [string, string][]; // label/value rows in a grey box, e.g. Device / Time
  closing?: string[]; // paragraphs after the details box
  list?: { title: string; items: string[] };
  listFirst?: boolean; // list straight after the paragraphs instead of at the end

  button?: { label: string; href: string };
  footnote?: string;
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif";
const P = 'margin:0 0 16px;font-size:15px;line-height:24px;color:#1F2430';

export function render(m: Mail, name: string): { html: string; text: string } {
  const hi = name ? `Hi ${esc(name.split(' ')[0])},` : 'Hi,';
  const details = m.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#F6F7F9;border:1px solid #E6E8EC;border-radius:10px"><tr><td style="padding:10px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${m.details.map(([k, v]) => `<tr><td style="padding:5px 0;width:90px;font-size:14px;line-height:20px;color:#6B7180;vertical-align:top">${esc(k)}</td><td style="padding:5px 0;font-size:14px;line-height:20px;color:#1F2430;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>
</td></tr></table>`
    : '';
  const list = m.list
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-left:3px solid #2B45D4;background:#F4F6FE;border-radius:0 10px 10px 0;padding:16px 18px">
<p style="margin:0 0 10px;font-size:15px;line-height:22px;color:#1F2430;font-weight:700">${esc(m.list.title)}</p>
<ul style="margin:0;padding-left:18px">${m.list.items.map((i) => `<li style="margin:0 0 8px;font-size:14px;line-height:22px;color:#1F2430">${i}</li>`).join('')}</ul>
</td></tr></table>`
    : '';
  const button = m.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 24px"><tr><td style="background:#2B45D4;border-radius:999px"><a href="${m.button.href.replace(/&(?!amp;)/g, '&amp;')}" style="display:inline-block;padding:12px 24px;font-size:15px;line-height:18px;font-weight:600;color:#ffffff;text-decoration:none">${esc(m.button.label)}</a></td></tr></table>`
    : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"></head>
<body style="margin:0;padding:0;background:#F2F3F5;font-family:${FONT};color:#1F2430">
${m.preview ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0">${esc(m.preview)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F3F5"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #E4E6EB;border-radius:14px">
<tr><td style="padding:28px 32px 0;font-size:18px;line-height:24px;font-weight:800;letter-spacing:-0.3px;color:#1F2430"><span style="color:#2B45D4">&#9679;</span> Overlay</td></tr>
<tr><td style="padding:20px 32px 32px">
<h1 style="margin:0 0 20px;font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.3px;color:#111522">${esc(m.title || m.subject)}</h1>
<p style="${P}">${hi}</p>
${m.paragraphs.map((p) => `<p style="${P}">${p}</p>`).join('\n')}
${details}
${m.listFirst ? list : ''}
${button}
${(m.closing || []).map((p) => `<p style="${P}">${p}</p>`).join('\n')}
${m.listFirst ? '' : list}
<p style="margin:0;font-size:15px;line-height:24px;color:#1F2430">Thanks,<br><b>The Overlay team</b></p>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td align="center" style="padding:20px 24px 0;font-size:12px;line-height:18px;color:#8A909C">
${m.footnote ? `${m.footnote}<br>` : ''}Questions? Just reply to this mail to reach a real person.<br><a href="${SITE}" style="color:#8A909C;text-decoration:underline">overlayai.dev</a>
</td></tr></table>
</td></tr></table></body></html>`;
  // A link whose text is its own address is written once in the text part.
  const strip = (s: string) => s
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g, (_m, href: string, label: string) => (label.replace(/&amp;/g, '&') === href.replace(/&amp;/g, '&') ? href : `${label} (${href})`))
    .replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const textList = m.list ? [m.list.title, ...m.list.items.map((i) => `- ${strip(i)}`), ''] : [];
  const text = [
    hi, '',
    ...m.paragraphs.flatMap((p) => [strip(p), '']),
    ...(m.details?.length ? [...m.details.map(([k, v]) => `${k}: ${v}`), ''] : []),
    ...(m.listFirst ? textList : []),
    ...(m.button ? [`${m.button.label}: ${m.button.href}`, ''] : []),
    ...(m.closing || []).flatMap((p) => [strip(p), '']),
    ...(m.listFirst ? [] : textList),
    'Thanks,', 'The Overlay team', '',
    ...(m.footnote ? [strip(m.footnote)] : []),
    `Questions? Just reply to this mail to reach a real person. ${SITE}`,
  ].join('\n');
  return { html, text };
}
