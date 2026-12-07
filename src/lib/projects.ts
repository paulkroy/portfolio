import { getCollection, type CollectionEntry } from 'astro:content';
import type { ImageMetadata } from 'astro';

export type Project = CollectionEntry<'projects'>;

export async function getProjects(): Promise<Project[]> {
  const projects = await getCollection('projects');
  return projects.sort((a, b) => a.data.order - b.data.order);
}

const shots = import.meta.glob<{ default: ImageMetadata }>('../assets/projects/*.png', { eager: true });

/** Screenshot captured by scripts/screenshot.mjs, if one exists. */
export function getShot(slug: string, kind: 'desktop' | 'mobile'): ImageMetadata | undefined {
  return shots[`../assets/projects/${slug}-${kind}.png`]?.default;
}

export function hostname(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

// Projects without a real suburb (online-only businesses, or a city-wide service) stay off the map.
const OFF_MAP = new Set(['Online store', 'Online', 'Melbourne']);

/** True when the project has a suburb worth pinning on the map. */
export function onMap(location: string): boolean {
  return !OFF_MAP.has(location);
}

/** Filter facets for the /work page, derived from each project's frontmatter. */
export interface Facets {
  platform: string;
  type: string;
  tech: string[];
  industry: string;
  agentic: boolean;
}

const AGENTIC = 'AI agents';

export function facets(project: Project): Facets {
  const { stack, services, industry } = project.data;
  const platform = stack.includes('Shopify') ? 'Shopify' : stack.includes('WordPress') ? 'WordPress' : 'Custom code';
  const store = services.includes('E-commerce') || stack.includes('WooCommerce') || stack.includes('Shopify');
  return {
    platform,
    type: store ? 'Online store' : 'Business website',
    tech: stack.filter((s) => s !== AGENTIC && s !== platform),
    industry,
    agentic: stack.includes(AGENTIC),
  };
}
