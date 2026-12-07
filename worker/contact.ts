// POST /api/contact: emails a contact-form message to Paul through Cloudflare Email Service.
//
// The contact page posts JSON with fetch. A plain HTML form post still gets a redirect to
// /contact-sent or back to /contact?error=1, but Turnstile needs JavaScript, so without it
// visitors are pointed to the email address instead.
//
// Spam protection: Cloudflare Turnstile (verified server-side), a per-IP rate limit, a hidden
// honeypot field that people never fill in, and a minimum time between page load and submit.

interface ContactEnv {
  EMAIL: SendEmail;
  CONTACT_LIMIT_IP: RateLimit;
  TURNSTILE_SECRET_KEY?: string;
}

const TO = 'paulkroy2000@gmail.com';
const FROM = { email: 'contact@paulkroy.tech', name: 'paulkroy.tech contact form' };
const MIN_FILL_MS = 3_000;
const LIMITS = { name: 100, email: 200, company: 120, message: 5_000 };
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

type Fields = { name: string; email: string; company: string; message: string; website: string; t: string; token: string };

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
  return {
    name: str('name'),
    email: str('email'),
    company: str('company'),
    message: str('message'),
    website: str('website'),
    t: str('t'),
    token: str('cf-turnstile-response'),
  };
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

/** Checks a Turnstile token with Cloudflare. Fails closed: no secret or no token means no email. */
async function passesTurnstile(token: string, ip: string, secret: string | undefined): Promise<boolean> {
  if (!secret) {
    console.error('TURNSTILE_SECRET_KEY is not set');
    return false;
  }
  if (!token || token.length > 2048) return false;
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (ip !== 'unknown') body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const outcome = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!outcome.success) console.warn('turnstile rejected', outcome['error-codes']);
    return outcome.success === true;
  } catch (err) {
    console.error('turnstile verify failed', err);
    return false;
  }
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

  if (!(await passesTurnstile(fields.token, ip, env.TURNSTILE_SECRET_KEY))) {
    return reply(false, 403, 'The spam check didn’t pass. Please refresh the page and try again, or email me directly.');
  }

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
