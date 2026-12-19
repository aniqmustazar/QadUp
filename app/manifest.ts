// Web app manifest: iPhone/iPad push needs the installed Home Screen app (REM-03, S-17). Icons: BRAND/LOGO.
import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'QadUp',
    short_name: 'QadUp',
    description: 'Make up missed prayers, one step at a time.',
    start_url: '/today',
    scope: '/',
    display: 'standalone',
    background_color: '#FAFAFF',                              // brand Porcelain = daybreak.css --paper
    theme_color: '#FAFAFF',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // The app icon carries its own background, so the platform may apply its corner mask (brand guidelines).
      { src: '/icons/maskable-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
