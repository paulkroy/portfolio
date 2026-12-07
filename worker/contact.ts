// POST /api/contact: emails a contact-form message to Paul through Cloudflare Email Service.
//
// Works with and without JavaScript: the contact page posts JSON with fetch, and a plain
// HTML form post (no JS) gets a redirect to /contact-sent or back to /contact?error=1.
//
// Spam protection without a captcha: a per-IP rate limit, a hidden honeypot field that
// people never fill in, and a minimum time between page load and submit.

interface ContactEnv {
  EMAIL: SendEmail;
  CONTACT_LIMIT_IP: RateLimit;
}

const TO = 'paulkroy2000@gmail.com';
const FROM = { email: 'contact@paulkroy.tech', name: 'paulkroy.tech contact form' };
const MIN_FILL_MS = 3_000;
const LIMITS = { name: 100, email: 200, company: 120, message: 5_000 };
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

type Fields = { name: string; email: string; company: string; message: string; website: string; t: string };

async function readFields(request: Request): Promise<Fields | null> {
  const type = request.headers.get('content-type') ?? '';
  let raw: Record<string, unknown>;
  try {
    if (type.includes('application/json')) {
      raw = await request.json();
    } else if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
      raw = Object.fromEntries(await request.formData());
    } else {
      return null;
    }
  } catch {
    return null;
  }
  const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '');
  return { name: str('name'), email: str('email'), company: str('company'), message: str('message'), website: str('website'), t: str('t') };
}

function validate(f: Fields): string | null {
  if (!f.name) return 'Please add your name.';
  if (!f.email || !EMAIL_RE.test(f.email)) return 'Please add a valid email address.';
  if (f.message.length < 10) return 'Please write a little more in your message.';
  if (f.name.length > LIMITS.name || f.email.length > LIMITS.email || f.company.length > LIMITS.company || f.message.length > LIMITS.message) {
    return 'One of the fields is too long.';
  }
  return null;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function handleContact(request: Request, env: ContactEnv): Promise<Response> {
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  const origin = new URL(request.url).origin;
  const reply = (ok: boolean, status: number, error?: string) =>
    wantsJson
      ? Response.json(ok ? { ok: true } : { ok: false, error }, { status })
      : Response.redirect(`${origin}${ok ? '/contact-sent' : '/contact?error=1#form'}`, 303);

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const { success } = await env.CONTACT_LIMIT_IP.limit({ key: ip });
  if (!success) return reply(false, 429, 'Too many messages. Please wait a minute and try again.');

  const fields = await readFields(request);
  if (!fields) return reply(false, 400, 'Something went wrong reading the form. Please try again.');

  // Bots: pretend it worked so they don't retry, but send nothing.
  const loadedAt = Number(fields.t);
  if (fields.website || (Number.isFinite(loadedAt) && loadedAt > 0 && Date.now() - loadedAt < MIN_FILL_MS)) {
    return reply(true, 200);
  }

  const problem = validate(fields);
  if (problem) return reply(false, 400, problem);

  const { name, email, company, message } = fields;
  const who = company ? `${name} (${company})` : name;
  const text = `${message}\n\n---\nFrom: ${who} <${email}>\nSent from the contact form on paulkroy.tech. Reply to this email to answer ${name}.`;
  const html = `<p style="white-space:pre-wrap">${escapeHtml(message)}</p><hr><p>From: ${escapeHtml(who)} &lt;${escapeHtml(email)}&gt;<br>Sent from the contact form on paulkroy.tech. Reply to this email to answer ${escapeHtml(name)}.</p>`;

  try {
    await env.EMAIL.send({
      from: FROM,
      to: TO,
      replyTo: { email, name },
      subject: `New message from ${who} via paulkroy.tech`,
      text,
      html,
    });
  } catch (err) {
    console.error('contact email failed', (err as { code?: string }).code ?? err);
    return reply(false, 502, `Sorry, the message couldn't be sent. Please email ${TO} directly.`);
  }

  return reply(true, 200);
}
