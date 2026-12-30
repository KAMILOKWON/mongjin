import mongjinTitle from '../../../assets/ui/brand/mongjin.png';
import rankingTitle from '../../../assets/ui/brand/ranking.png';
import quickTitle from '../../../assets/ui/brand/quick-match.png';

const titles = {
  몽진: { source: mongjinTitle, ratio: 1897 / 829, padding: 1.24 },
  랭킹: { source: rankingTitle, ratio: 1862 / 845, padding: 1.39 },
  '빠른 대전': { source: quickTitle, ratio: 2172 / 724, padding: 1.55 },
};

export function BrandTitle({ title, size = 34 }: { title: string; size?: number }) {
  const asset = titles[title as keyof typeof titles];
  if (!asset) return <span>{title}</span>;
  return <img className="ait-brand-title" src={asset.source} alt={title} style={{ width: `${size * asset.ratio * asset.padding / 16}rem`, maxWidth: '100%', height: 'auto' }} />;
}

export function ScreenNav({ title, onBack, backLabel = '뒤로' }: { title: string; onBack: () => void; backLabel?: string }) {
  return (
    <header className="ait-nav">
      <button type="button" className="ait-nav-back" data-waiting-protected onClick={onBack} aria-label={backLabel}>
        <AppIcon name="back" />
      </button>
      <h2 data-waiting-protected><BrandTitle title={title} size={title === '빠른 대전' ? 30 : 34} /></h2>
      <span className="waiting-nav-anchor" data-waiting-anchor-slot aria-hidden="true" />
    </header>
  );
}

export function AppIcon({ name, size = 22 }: { name: 'back' | 'forward' | 'profile' | 'mail' | 'close' | 'turn-left' | 'turn-right'; size?: number }) {
  return <svg className="ait-app-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {name === 'back' ? <path d="m15 18-6-6 6-6" /> : null}
    {name === 'forward' ? <path d="m9 18 6-6-6-6" /> : null}
    {name === 'profile' ? <><circle cx="12" cy="7" r="3.5" /><path d="M5 21v-3a7 7 0 0 1 14 0v3" /></> : null}
    {name === 'mail' ? <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7.5 8 6 8-6" /></> : null}
    {name === 'close' ? <path d="M6 6l12 12M18 6 6 18" /> : null}
    {name === 'turn-left' ? <path d="M20 12H4m7-7-7 7 7 7" /> : null}
    {name === 'turn-right' ? <path d="M4 12h16m-7-7 7 7-7 7" /> : null}
  </svg>;
}
