// Web app manifest: iPhone/iPad push needs the installed Home Screen app (REM-03, S-17).
import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'QadUp',
    short_name: 'QadUp',
    description: 'Make up missed prayers, one step at a time.',
    start_url: '/today',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    // shortcut: only the favicon exists; 192 and 512 px PNG icons are requested from Ainin before release.
    icons: [{ src: '/favicon.ico', sizes: 'any', type: 'image/x-icon' }],
  };
}
