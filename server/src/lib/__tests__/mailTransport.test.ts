import { describe, it, expect, vi } from 'vitest';
import { resendTransport } from '../mailTransport';

describe('resendTransport', () => {
  const mail = { from: 'Overlay <hello@overlayai.dev>', to: 'a@b.dev', subject: 'Hi', text: 't', html: '<p>h</p>', replyTo: 'hello@overlayai.dev' };

  it('posts the mail to the Resend API with the key', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'x' }), { status: 200 }));
    await expect(resendTransport('re_test', fetchFn as any).sendMail(mail)).resolves.toEqual({ id: 'x' });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toMatchObject({ to: ['a@b.dev'], subject: 'Hi', reply_to: 'hello@overlayai.dev' });
  });

  it('throws when Resend refuses, so callers can retry later', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('bad domain', { status: 403 }));
    await expect(resendTransport('re_test', fetchFn as any).sendMail(mail)).rejects.toThrow('Resend API 403');
  });
});
