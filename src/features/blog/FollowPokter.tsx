import { POKTER_SOCIAL_LINKS } from '@/lib/social/links';
import { siteUrl } from '@/lib/site';
import { Icon } from '@/ui/icons';
import { SocialMarks } from '@/ui/SocialMarks';

const LINK = 'inline-flex min-h-11 items-center gap-2.5 rounded-full bg-sunken px-5 text-[15px] font-medium transition-colors hover:bg-ink hover:text-paper';

/** Under every post: where to hear about the next one. */
export function FollowPokter() {
  const places = [
    { name: new URL(siteUrl()).host, href: siteUrl(), Mark: Icon.Globe },
    { name: 'X', href: POKTER_SOCIAL_LINKS.x, Mark: SocialMarks.X },
    { name: 'Telegram', href: POKTER_SOCIAL_LINKS.telegram, Mark: SocialMarks.Telegram },
    { name: 'Discord', href: POKTER_SOCIAL_LINKS.discord, Mark: SocialMarks.Discord },
  ];
  return (
    <section aria-labelledby="follow-pokter" className="mx-auto mt-16 max-w-[700px] sm:mt-20">
      <h2 id="follow-pokter" className="t-h2 text-balance">Follow us to stay updated on everything on Pokter.</h2>
      <ul className="mt-5 flex flex-wrap gap-2.5">
        {places.map(({ name, href, Mark }) => (
          <li key={name}>
            <a href={href} target="_blank" rel="noreferrer noopener" className={LINK}><Mark size={16} /> {name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
