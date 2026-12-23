import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import localFont from 'next/font/local';

import './globals.css';
import { CAMPAIGN_BAR_KEY } from '@/lib/campaign/bar';
import { CAMPAIGN_ENDS_AT } from '@/lib/campaign/window';
import { SITE_DEFINITION, SITE_DESCRIPTION, SITE_PURPOSE, siteUrl } from '@/lib/site';
import { PwaProvider } from '@/shell/PwaProvider';
import { SavedAgentMonitor } from '@/shell/SavedAgentMonitor';
import { NavigationMemory } from '@/shell/NavigationMemory';

/*
 * One family and a readout face, both self-hosted (SIL OFL 1.1, licences in
 * ./fonts). Instrument Sans is variable in weight and width, so display
 * sizes run it condensed and working sizes at normal width without a
 * second family. JetBrains Mono carries every measurement.
 */
const instrument = localFont({
  src: [{ path: './fonts/instrument-sans.woff2', weight: '400 700', style: 'normal' }],
  variable: '--font-instrument',
  display: 'swap',
  declarations: [{ prop: 'font-stretch', value: '75% 100%' }],
});

const jetbrains = localFont({
  src: [{ path: './fonts/jetbrains-mono.woff2', weight: '400 700', style: 'normal' }],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f1eb' },
    { media: '(prefers-color-scheme: dark)', color: '#141517' },
  ],
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    /*
     * The tab and the search result say what the site is for, in the words
     * someone looking for it types.
     *
     * The hero's two-sentence line is the right hook on a page and the
     * wrong one in a tab, which truncates it. Its replacement here, "The
     * agents that answered", fit the tab but told a search result nothing:
     * someone asking where to hire an AI agent on BNB Chain was shown
     * titles that said so, and this one did not. The social cards, which
     * have room for the hook, still carry the full line below.
     */
    default: `Pokter — ${SITE_PURPOSE}`,
    template: '%s · Pokter',
  },
  description: SITE_DESCRIPTION,
  applicationName: 'Pokter',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Pokter' },
  formatDetection: { telephone: false },
  openGraph: {
    type: 'website',
    siteName: 'Pokter',
    title: 'Most agents can’t be hired. These can.',
    description: 'We call every agent on BNB Chain and publish what came back. Hire on the record, not the pitch.',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@usepokter',
    creator: '@usepokter',
    title: 'Most agents can’t be hired. These can.',
    description: 'We call every agent on BNB Chain and publish what came back. Hire on the record, not the pitch.',
  },
};

/*
 * Runs once, before first paint, on a full page load only. Two jobs:
 * mark the campaign closed once its deadline has passed, which hides the
 * strip and everything marked `data-campaign-live` (a page can be older
 * than the deadline: cached, restored, or rendered before it), or hide just
 * the strip if it was dismissed; and mark which hash tab a shared link
 * points at so that tab paints first. The tab CSS is generated
 * per page for its own tab ids, so an unknown id here does nothing.
 */
const BOOT = `(function(){var d=document.documentElement;try{if(Date.now()>${CAMPAIGN_ENDS_AT.getTime()})d.dataset.campaign='closed';else if(localStorage.getItem(${JSON.stringify(CAMPAIGN_BAR_KEY)})==='hidden')d.dataset.campaignBar='hidden';}catch(e){}var h=location.hash.slice(1);if(/^[a-z][a-z0-9-]{0,31}$/.test(h))d.dataset.hashTab=h;})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Stamped from a cookie during SSR so the first byte has the right palette.
  const theme = (await cookies()).get('pokter-theme')?.value;
  const explicit = theme === 'light' || theme === 'dark' ? theme : undefined;
  const origin = siteUrl();
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: 'Pokter',
        url: origin,
        logo: `${origin}/brand/pokter-app-icon-512.png`,
        description: SITE_DEFINITION,
        sameAs: ['https://x.com/usepokter', 'https://github.com/Pokter-xyz/pokter', 'https://github.com/Pokter-xyz'],
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: origin,
        name: 'Pokter',
        description: SITE_DESCRIPTION,
        publisher: { '@id': `${origin}/#organization` },
        inLanguage: 'en',
      },
    ],
  };

  return (
    /* data-scroll-behavior: Next 16 no longer turns off globals.css's smooth scrolling while it moves the page during a navigation; this asks it to. */
    <html lang="en" data-theme={explicit} data-scroll-behavior="smooth" className={`${instrument.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
        />
      </head>
      <body>
        <PwaProvider>
          <SavedAgentMonitor />
          <NavigationMemory />
          {children}
        </PwaProvider>
      </body>
    </html>
  );
}
