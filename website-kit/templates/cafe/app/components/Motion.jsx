'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/* Site-wide GSAP choreography: hero entrance, scroll reveals, photo parallax and a gallery that speeds up with the scroll.
   Loaded after hydration, wrapped in matchMedia so reduced-motion visitors get none of it. The `motion` class on <html>
   (set by an inline script in the layout) only hides hero text until this runs; a CSS failsafe reveals it if this never does. */
const REVEAL = [
  '.section h2', '.section > .wrap > .lede', '.section .eyebrow', '.moments-head', '.priced li', '.food .button',
  '.roof-head', '.roof-grid figure:not(.roof-main)', '.roof-actions', '.dreams-copy > *', '.journal-preview .wrap > *',
  '.reel', '.reviews-summary > *', '.review', '.visit-grid > div', '.faq details', '.faq-title', '.blog-card', '.menu-block', '.photo-wall li',
  '.about-pair figure', '.prose p', '.contact-block > *', '.foot-grid > *',
].join(',');
const PARALLAX = '.hero-photo, .roof-main, .entrance-photo, .dish-photo, .about-pair figure';

export default function Motion() {
  const pathname = usePathname();
  useEffect(() => {
    let mm, dead = false;
    (async () => {
      try {
        const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger'), import('gsap/SplitText')]);
        if (dead) return;
        gsap.registerPlugin(ScrollTrigger, SplitText);
        mm = gsap.matchMedia();
        mm.add('(prefers-reduced-motion: no-preference)', () => {
          const root = document.documentElement;
          root.classList.add('motion');
          const q = (selector) => gsap.utils.toArray(selector);

          /* hero entrance */
          const hero = q('.hero [data-in]');
          if (hero.length) {
            const h1 = document.querySelector('.hero h1[data-in]');
            const rest = hero.filter((el) => el !== h1);
            const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
            if (h1) {
              gsap.set(h1, { opacity: 1 });
              const split = SplitText.create(h1, { type: 'words', mask: 'words' });
              tl.from(split.words, { yPercent: 118, duration: 1, stagger: .09 }, .1);
            }
            tl.fromTo(rest, { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: .8, stagger: .12 }, .05);
          }

          /* photo parallax (the image is scaled up slightly inside its clipped frame to leave room to travel) */
          q(PARALLAX).forEach((figure, i) => {
            const img = figure.querySelector('img');
            if (!img) return;
            const inView = figure.getBoundingClientRect().top < innerHeight;
            if (inView) gsap.fromTo(img, { scale: 1 }, { scale: 1.12, duration: 1.4, ease: 'power2.out' });
            else gsap.set(img, { scale: 1.12 });
            gsap.fromTo(img, { yPercent: -5 }, { yPercent: 5, ease: 'none', scrollTrigger: { trigger: figure, start: 'top bottom', end: 'bottom top', scrub: .6 } });
          });

          /* scroll reveals for everything below the fold */
          const candidates = q(REVEAL).filter((el) => !el.closest('.hero, .marquee') && el.getBoundingClientRect().top > innerHeight * .92);
          const set = new Set(candidates);
          const targets = candidates.filter((el) => { for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false; return true; });
          gsap.set(targets, { opacity: 0, y: 34 });
          ScrollTrigger.batch(targets, {
            start: 'top 90%', once: true,
            onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: .9, stagger: .09, ease: 'power3.out', overwrite: true, clearProps: 'transform' }),
          });

          /* the photo gallery drifts faster while you scroll, then settles */
          const anims = q('.marquee-track').flatMap((t) => t.getAnimations());
          let target = 1, rate = 1;
          const st = ScrollTrigger.create({ onUpdate: (self) => { target = Math.max(target, 1 + Math.min(Math.abs(self.getVelocity()) / 350, 5)); } });
          const tick = () => {
            target += (1 - target) * .04;
            const next = rate + (target - rate) * .12;
            if (Math.abs(next - rate) < .002 && Math.abs(next - 1) < .01) { if (rate !== 1) anims.forEach((a) => a.updatePlaybackRate(1)); rate = 1; return; }
            rate = next;
            anims.forEach((a) => a.updatePlaybackRate(rate));
          };
          if (anims.length) gsap.ticker.add(tick);

          return () => {
            gsap.ticker.remove(tick);
            st.kill();
            anims.forEach((a) => a.updatePlaybackRate(1));
            root.classList.remove('motion');
          };
        });
      } catch {
        document.documentElement.classList.remove('motion');
      }
    })();
    return () => { dead = true; mm?.revert(); };
  }, [pathname]);
  return null;
}
