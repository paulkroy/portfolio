import { getImage } from 'astro:assets';
import { getProjects, getShot } from '../../lib/projects';

/** Small webp thumbnails of every client project, for the Lab demos. */
export async function projectThumbs(width = 640) {
  const projects = await getProjects();
  const out: { slug: string; name: string; industry: string; src: string }[] = [];
  for (const p of projects) {
    const shot = getShot(p.id, 'desktop');
    if (!shot) continue;
    const img = await getImage({ src: shot, width, format: 'webp', quality: 75 });
    out.push({ slug: p.id, name: p.data.name, industry: p.data.industry, src: img.src });
  }
  return out;
}
