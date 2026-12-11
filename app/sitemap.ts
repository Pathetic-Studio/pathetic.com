import { MetadataRoute } from "next";
import { groq } from "next-sanity";
import { sanityFetch } from "@/sanity/lib/live";
import { fetchJobsPage } from "@/sanity/lib/fetch-jobs-page";
import { BOARD_PATH } from "@/components/jobs/breakout/noticeboard-location";
import { BREAKOUT_JOBS } from "@/components/jobs/breakout/preview-jobs";

async function getPagesSitemap(): Promise<MetadataRoute.Sitemap> {
  const pagesQuery = groq`
    *[_type == 'page' && !(string::split(slug.current, '/')[0] in ['jobs', 'jobs-breakout'])] | order(slug.current) {
      'url': $baseUrl + select(slug.current == 'index' => '', '/' + slug.current),
      'lastModified': _updatedAt,
      'changeFrequency': 'daily',
      'priority': select(
        slug.current == 'index' => 1,
        0.5
      )
    }
  `;

  const { data } = await sanityFetch({
    query: pagesQuery,
    params: {
      baseUrl: process.env.NEXT_PUBLIC_SITE_URL,
    },
  });

  return data;
}

async function getPostsSitemap(): Promise<MetadataRoute.Sitemap> {
  const postsQuery = groq`
    *[_type == 'post'] | order(_updatedAt desc) {
      'url': $baseUrl + '/blog/' + slug.current,
      'lastModified': _updatedAt,
      'changeFrequency': 'weekly',
      'priority': 0.7
    }
  `;

  const { data } = await sanityFetch({
    query: postsQuery,
    params: {
      baseUrl: process.env.NEXT_PUBLIC_SITE_URL,
    },
  });

  return data;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, posts, jobsPage] = await Promise.all([
    getPagesSitemap(),
    getPostsSitemap(),
    fetchJobsPage(),
  ]);

  const boardUrl = new URL(BOARD_PATH, process.env.NEXT_PUBLIC_SITE_URL).href;
  const jobs = jobsPage?.noindex ? [] : [
    { url: boardUrl },
    ...BREAKOUT_JOBS.map(job => ({ url: `${boardUrl}/${job.slug}` })),
  ];
  return [...pages, ...jobs, ...posts];
}
