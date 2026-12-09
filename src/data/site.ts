export const site = {
  name: 'Paul Roy',
  role: 'Web developer',
  location: 'Melbourne, Australia',
  email: 'paulkroy2000@gmail.com',
  url: 'https://paulkroy.tech',
  github: 'https://github.com/paulkroy',
  linkedin: 'https://www.linkedin.com/in/paul-r-13b115239',
  source: 'https://github.com/paulkroy/portfolio',
  resume: '/Paul_Roy_Resume.pdf',
  // Cloudflare Turnstile site key (public). The secret lives in the Worker as TURNSTILE_SECRET_KEY.
  turnstileSiteKey: '0x4AAAAAAGkPJU6WQhmhhtLa',
  education: 'Bachelor of IT, RMIT University',
  workRights: 'Full work rights to Apr 2027 (subclass 485)',
  // Quote from Paul's employer, shown on the home page. Only real, approved words go here.
  // Set to null to hide the section.
  testimonial: null as null | { quote: string; name: string; title: string; company: string; companyUrl?: string },
  description:
    'Paul Roy is a Melbourne web developer who designs and builds websites for local businesses, from WordPress and WooCommerce to hand-built Astro sites on Cloudflare.',
};
