import { rejectedResponse } from './rejected-response'
// The installed Lobby works without JavaScript. A provisioned client portal
// adds the company information intended for every visitor.
import { checkIdentity, deploymentLine, type EditionIdentity } from './identity'
import { admitted, baseFirstRun, setupState, type ClaimRead, type SetupState } from './setup-state'
import { ink } from './theme-frame'

interface LobbyBindings { DB: D1Database; AUTH_ORIGIN: string }
export interface ClientPortalProfile { about: string; services: string[]; email: string; phone: string; website: string }

// Every colour, face and radius is the seed's declared --rer-* token, each with
// a readable neutral when the theme cannot load.
const STYLE = `
*,*::before,*::after{box-sizing:border-box}html,body{margin:0;min-height:100%}
body{background:var(--grid-paper),var(--paper);color:var(--ink);font-family:var(--rer-font-body);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
.door{position:relative;min-height:100vh;min-height:100dvh;isolation:isolate;display:grid;place-items:center;padding:64px 20px 260px}
.door-art{position:absolute;left:0;right:0;bottom:0;height:240px;overflow:hidden;pointer-events:none;z-index:-1;-webkit-mask-image:linear-gradient(to bottom,transparent,#000 30%);mask-image:linear-gradient(to bottom,transparent,#000 30%)}.door-art img{width:100%;height:100%;display:block;object-fit:cover;object-position:center 88%}
.door-card{display:flex;flex-direction:column;align-items:center;text-align:center;width:100%;max-width:520px;background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-lg);padding:40px 36px 36px;box-shadow:var(--shadow-float)}
h1{margin:0;font-size:34px;font-weight:800;line-height:1}.lockup{display:inline-flex;align-items:center;gap:12px;max-width:100%;color:var(--ink);text-decoration:none}.mark{width:34px;height:38px;display:block}.word{font-family:var(--rer-font-heading);font-weight:800;letter-spacing:-.045em}
.line{margin:24px 0 0;font-size:17px;line-height:1.5;max-width:40ch;color:var(--body)}
.btn{margin-top:28px;display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:50px;padding:12px 24px;border-radius:var(--radius);background:var(--rer-brand-accent,var(--ox));color:var(--rer-brand-accent-text,#fff);text-decoration:none;font-size:17px;font-weight:650;box-shadow:0 1px 0 rgba(255,255,255,.14) inset,0 12px 24px -14px color-mix(in srgb,var(--rer-brand-accent,var(--ox)) 85%,transparent)}.btn:hover{box-shadow:inset 0 0 0 2px currentColor}.btn svg{width:18px;height:18px}
.credit{margin:22px 0 0;font-size:15px;color:var(--muted)}.credit a{color:var(--blue);text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:1.5px}:focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.portal-details{margin-top:24px;width:100%;color:var(--body);overflow-wrap:anywhere}.portal-details h2{font-size:16px;margin:0 0 8px;color:var(--ink)}.portal-details p{margin:0 0 16px}.portal-details ul{margin:0;padding:0;list-style:none}.portal-details section+section{margin-top:16px}.portal-details a{color:var(--blue);text-underline-offset:3px}
@media(max-width:600px){.door{padding:40px 16px 200px}.door-card{padding:32px 20px 28px}.door-art{height:180px}h1{font-size:30px}.mark{width:29px;height:32px}}
`

const ARROW = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5"/></svg>'
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!))
const hashes = new Map<string, Promise<string>>()
const digest = async (text: string) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))))

const accentStyle = (identity: EditionIdentity) => identity.accentColor ? `:root{--rer-brand-accent:${identity.accentColor};--rer-brand-accent-text:${ink(identity.accentColor)}}` : ''

function portalDetails(profile: ClientPortalProfile): string {
  const about = profile.about ? `<p>${escape(profile.about)}</p>` : ''
  const services = profile.services.length ? `<section><h2>Services</h2><ul>${profile.services.map(service => `<li>${escape(service)}</li>`).join('')}</ul></section>` : ''
  const phone = profile.phone.replace(/[().\s-]/g, '')
  const links = [
    profile.email && `<a href="mailto:${encodeURIComponent(profile.email).replace('%40', '@')}">${escape(profile.email)}</a>`,
    profile.phone && (/^\+?\d{7,15}$/.test(phone) ? `<a href="tel:${phone}">${escape(profile.phone)}</a>` : escape(profile.phone)),
    /^https?:\/\//i.test(profile.website) && `<a href="${escape(profile.website)}">Company website</a>`,
  ].filter(Boolean)
  const contact = links.length ? `<section><h2>Contact your builder</h2><ul>${links.map(link => `<li>${link}</li>`).join('')}</ul></section>` : ''
  return about || services || contact ? `<div class="portal-details">${about}${services}${contact}</div>` : ''
}

export function lobbyHtml(identity: EditionIdentity, state: SetupState, profile?: ClientPortalProfile | null): string {
  checkIdentity(identity)
  const claimed = state === 'claimed', product = escape(identity.product)
  const deployment = escape(identity.deployment)
  const line = profile ? 'Sign in with the email address on your invitation to see project updates and review decisions.' : claimed ? escape(deploymentLine(identity)) : `This ${deployment} is waiting for its owner.`
  const action = claimed ? `<a class="btn" href="${escape(identity.signInPath)}">${profile ? 'Sign in to your project' : 'Sign in'}${ARROW}</a>` : `<a class="btn" href="/setup">Finish setup${ARROW}</a>`
  const credit = claimed
    ? `<p class="credit">Powered by <a href="${escape(identity.runSite)}">${profile ? 'Plinth' : product}</a>, free and open source</p>`
    : identity.manualSetupTokenClaim ? '<p class="credit">You’ll need the setup token from your install.</p>' : ''
  const title = claimed ? `${deployment} · ${product}` : `Finish setup · ${deployment}`
  const art = identity.band ? `<div class="door-art" aria-hidden="true"><img src="${escape(identity.band)}" alt=""></div>` : ''
  return `<!doctype html><html lang="en" data-state="${state}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>`
    + `<link rel="icon" href="${escape(identity.mark)}">${identity.fonts ? `<link rel="stylesheet" href="${escape(identity.fonts)}">` : ''}<link rel="stylesheet" href="${escape(identity.theme)}"><style>${accentStyle(identity)}${STYLE}</style></head>`
    + `<body><main class="door">${art}<section class="door-card"><h1><a class="lockup" href="/"><img class="mark" src="${escape(identity.mark)}" alt=""><span class="word">${deployment}</span></a></h1>`
    + `<p class="line">${line}</p>${action}${profile ? portalDetails(profile) : ''}${credit}</section></main></body></html>`
}

/**
 * Answer GET or HEAD / with the Lobby, rendered on the server from the stored
 * claim state (`claimed`: the same read the seed gives setupStateResponse).
 * Returns null for every other path and when the edition keeps its own page
 * at / (installedHome: 'page').
 */
export async function lobbyResponse(request: Request, bindings: LobbyBindings, identity: EditionIdentity, claimed: ClaimRead = baseFirstRun, readProfile?: (db: D1Database) => Promise<ClientPortalProfile | null>): Promise<Response | null> {
  if (new URL(request.url).pathname !== '/' || identity.installedHome !== 'lobby') return null
  const base = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-rer-document': 'lobby' }
  // Another origin or Host gets the app's ordinary document 404.
  if (!admitted(request, bindings.AUTH_ORIGIN)) return rejectedResponse(request, new Response('Not found', { status: 404, headers: base }))
  if (request.method !== 'GET' && request.method !== 'HEAD') return rejectedResponse(request, new Response(null, { status: 405, headers: { ...base, allow: 'GET, HEAD' } }))
  let state: SetupState, profile: ClientPortalProfile | null | undefined
  try {
    state = await setupState(bindings.DB, claimed)
    if (state === 'claimed') profile = await readProfile?.(bindings.DB)
  } catch { return Response.json({ error: 'setup_unavailable' }, { status: 503, headers: base }) }
  const style = accentStyle(identity) + STYLE
  if (!hashes.has(style)) hashes.set(style, digest(style))
  const policy = `default-src 'none'; style-src 'self' 'sha256-${await hashes.get(style)}'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  return new Response(request.method === 'HEAD' ? null : lobbyHtml(identity, state, profile), { headers: { ...base, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy } })
}
