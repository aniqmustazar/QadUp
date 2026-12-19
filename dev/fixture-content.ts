import type { GuideContent } from '@/components/qada/QadaDetails';

export const fixtureSource = { title: 'Sample source · Sumber contoh', publisher: 'Fictional reference · Rujukan rekaan', url: 'https://example.org/qadup-sample' };
export const fixtureGuide: GuideContent = {
  steps: [
    { text: { en: 'This sample card demonstrates where preparation and the verified written steps appear.', ms: 'Kad contoh ini menunjukkan tempat persediaan dan langkah bertulis yang disahkan dipaparkan.' } },
    { ar: 'اللَّهُ أَكْبَرُ', rumi: 'Allāhu akbar', text: { en: 'Allah is the Greatest.', ms: 'Allah Maha Besar.' } },
  ],
  sources: [fixtureSource],
};

export const fixturePauseUntil = '2026-12-20T00:00:00+08:00';
