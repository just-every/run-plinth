import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import { fontLinks } from '../base/font-head'
import { pageStyle } from '../base/page-style'
import { introCss, introGuardScript } from '../base/hydration/intro-guard'
import { appearance } from '../appearance'
import { ink } from '../base/theme-frame'

const accentStyle = `:root{--rer-brand-accent:${appearance.primaryColor};--rer-brand-accent-text:${ink(appearance.primaryColor)}}`

// Hydration units (src/base/hydration/README.md): every page section and any
// root chrome sits in a HydrationUnit. Never set shellComponent, wrapInSuspense
// or pendingComponent on this root route.
export const Route = createRootRoute({
  head: () => ({ meta: [{ charSet: 'utf-8' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }, { title: appearance.name }], links: [{ rel: 'icon', href: '/favicon.ico', sizes: '32x32' }, { rel: 'icon', type: 'image/svg+xml', href: '/brand/favicon-32.svg' }, { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }] }),
  notFoundComponent: () => <h1>Not found</h1>,
  component: () => <html lang="en"><head>
    {fontLinks.map(link => <link key={link.href} {...link} />)}
    <link rel="stylesheet" href="/rer-theme.css" />
    <HeadContent />
    <script dangerouslySetInnerHTML={{ __html: introGuardScript }} />
    <style>{introCss}</style>
    <style>{pageStyle}</style>
    <style>{accentStyle}</style>
  </head><body><Outlet /><Scripts /></body></html>,
})
