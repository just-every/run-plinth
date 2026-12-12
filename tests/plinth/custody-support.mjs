import assert from 'node:assert/strict'
import { accessToken, autonomousPolicy, policyEnvelope, signJws } from '../../src/modules/agent-door/conformance/crypto.mjs'

// Each rehearsal has its own issuer key. All requests stay on the fixture Worker.
export async function businessFixture() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const signer = { privateKey: keys.privateKey, kid: 'fixture', issuer: 'https://business.example.test', installationId: 'destination-fixture' }
  const publicKeys = { fixture: await crypto.subtle.exportKey('jwk', keys.publicKey) }
  const trustBindings = {
    RER_OWNER_CLAIM_ISSUER: signer.issuer, RER_OWNER_CLAIM_INSTALLATION_ID: signer.installationId,
    RER_OWNER_CLAIM_PUBLIC_KEYS: JSON.stringify(publicKeys),
    RER_BUSINESS_TRUST: JSON.stringify({ v: 1, issuer: signer.issuer, audience: 'self-host', subject: signer.installationId, keys: publicKeys }),
  }
  const owner = 'destination-owner', email = 'builder@example.com'
  function context(f, business) {
    return { signer, business, origin: f.origin, revision: 0, seq: 0, person: { sub: owner, email }, agentId: 'fixture-agent',
      consent: 'fixture-consent', surface: { tools: [{ scope: 'jobs:read' }] } }
  }
  return { trustBindings,
    async pair(f, business) {
      const iat = Math.floor(Date.now() / 1000)
      const settings = await signJws(keys.privateKey, signer.kid, 'rer-business-settings+jwt', {
        v: 1, iss: signer.issuer, aud: 'self-host', sub: signer.installationId, business, email, owner_id: owner,
        rev: 1, iat, exp: iat + 60, jti: crypto.randomUUID(), values: {}, team: [], logo: null,
      })
      const accepted = await f.json('/api/rer/business-settings', { method: 'POST', body: { settings } })
      assert.equal(accepted.status, 200)
      assert.equal(accepted.value.rev, 1)
      const { policy } = await policyEnvelope(context(f, business), autonomousPolicy())
      assert.equal((await f.request('/api/rer/agent-policy', { method: 'POST', body: { policy } })).status, 200)
    },
    async read(f, business) {
      const token = await accessToken(context(f, business))
      return f.json('/mcp', { method: 'POST', token, body: {
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'plinth.jobs.list', arguments: {} },
      } })
    },
    async feed(f, business, after = 0) {
      const iat = Math.floor(Date.now() / 1000)
      const pull = await signJws(keys.privateKey, signer.kid, 'rer-agent-decisions+jwt', {
        v: 1, iss: signer.issuer, aud: f.origin, sub: signer.installationId, business, after, limit: 50, iat, exp: iat + 60, jti: crypto.randomUUID(),
      })
      return f.request('/api/rer/agent-decisions', { method: 'POST', body: { pull } })
    },
  }
}

export const historicalDecision = 'synthetic-plinth-relay-decision'
const pendingApproval = 'synthetic-plinth-pending-approval'
const review = 'synthetic-plinth-marked-review'
const reviewedDecision = 'synthetic-plinth-reviewed-decision'

export async function archiveBusinessHistory(f) {
  const id = historicalDecision, at = new Date().toISOString()
  const operator = await f.db.prepare("SELECT id FROM oa_operators WHERE role='owner'").first('id')
  const row = { id, at, tool: 'plinth.jobs.list', decision: 'approval', outcome: 'pending',
    door: 'mcp', consent: 'source-consent', agent: { id: 'agent', name: 'Archive agent' },
    sponsor: { id: operator, name: 'Builder' }, classes: [], approval: { id: pendingApproval, by: [] }, review: null }
  const reviewed = { ...row, id: reviewedDecision, decision: 'review', outcome: 'done', approval: null, review: { id: review, by: null } }
  const now = Math.floor(Date.now() / 1000)
  await f.db.batch([
    f.db.prepare(`INSERT INTO agent_door_installer_grants(id,token_hash,request_jti,kid,agent,agent_name,job,scopes,sponsor,issued_at,expires_at)
      VALUES('grant','source-only-digest','request','fixture','agent','Installer','jobs','["jobs:read"]',?,?,?)`).bind(operator,now,now+3600),
    f.db.prepare(`INSERT INTO agent_door_access_revocations(issuer,origin,business,installation_id,token_id,token_exp)
      VALUES('https://business.example.test',?,'source-business','source-installation','retired-access',?)`).bind(f.origin,now+900),
    f.db.prepare("INSERT INTO bs_settings(singleton,rev,document,owner_id,stopped,token) VALUES(1,57,?,'source-owner',1,'fixture-source-nonce')")
      .bind(JSON.stringify({ business: 'source-business', team: [] })),
    f.db.prepare("INSERT INTO bs_team(email,operator_id,invite,state,business_id,business_role) VALUES('fixture@example.test',?,2,'active','source-member','admin')").bind(operator),
    f.db.prepare('INSERT INTO agent_door_state(id,envelope) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET envelope=excluded.envelope').bind(JSON.stringify({business:'source-business'})),
    f.db.prepare("INSERT INTO agent_door_approvals(id,state,saved) VALUES(?,'pending',?)").bind(pendingApproval,JSON.stringify({ decision_id: id })),
    f.db.prepare("INSERT INTO agent_door_reviews(id,state,saved) VALUES(?,'open',?)").bind(review,JSON.stringify({ decision_id: reviewedDecision, principal: { person: row.sponsor, agent: row.agent }, reviewers: ['sponsor'], classes: [], tool: row.tool })),
    f.db.prepare("INSERT INTO agent_door_audit(id,at,agent,classes,row) VALUES(?,?,'agent','[]',?)").bind(id,at,JSON.stringify(row)),
    f.db.prepare("INSERT INTO agent_door_audit(id,at,agent,classes,row) VALUES(?,?,'agent','[]',?)").bind(reviewed.id,at,JSON.stringify(reviewed)),
    f.db.prepare('INSERT INTO agent_door_relay(decision_id,business) VALUES(?,?)').bind(id,'source-business'),
    f.db.prepare('UPDATE agent_door_approvals SET approvals=? WHERE id=?').bind(JSON.stringify([{ ref: 'sponsor', person: operator, name: 'Historical builder' }]),pendingApproval),
  ])
  const marked = await f.json('/agents/api/reviews/' + review + '/reviewed', { method: 'POST', cookie: f.owner, body: {} })
  assert.equal(marked.status, 200)
  assert.equal(await f.db.prepare('SELECT business FROM agent_door_relay WHERE decision_id=?').bind(id).first('business'),'source-business')
}

// Read attribution through the owner door after the source requests are gone.
export async function verifyRecoveredBusiness(receiver, cookie, business) {
  assert.equal(await receiver.db.prepare('SELECT rev FROM bs_settings').first(), null)
  assert.equal(await receiver.db.prepare('SELECT email FROM bs_team').first(), null)
  assert.equal((await business.read(receiver, 'source-business')).status, 401)
  await business.pair(receiver, 'destination')
  assert.deepEqual((await (await business.feed(receiver, 'destination')).json()).decisions, [])
  assert.equal((await business.feed(receiver, 'source-business')).status, 404)
  const audit = await receiver.json('/agents/api/audit', { cookie })
  assert.equal(audit.status, 200)
  const rows = [...audit.value.rows]
  let page = audit.value
  while (page.rows.length && !rows.some(row => row.id === reviewedDecision)) {
    page = (await receiver.json('/agents/api/audit?after=' + page.cursor, { cookie })).value
    rows.push(...page.rows)
  }
  const approved = rows.find(row => row.id === historicalDecision)
  const reviewed = rows.find(row => row.id === reviewedDecision)
  assert.deepEqual(approved.approval.names, ['Historical builder'])
  assert.deepEqual(approved.approval.by, [approved.sponsor.id])
  assert.equal(reviewed.review.by, reviewed.sponsor.id)
  assert.equal(reviewed.review.name, 'Builder')
  const activity = await (await receiver.request('/agents', { cookie })).text()
  assert.match(activity, /Approved by Historical builder/)
  assert.match(activity, /Reviewed by Builder/)
  assert.ok(!activity.includes('/agents/approvals/' + pendingApproval))
  assert.equal((await receiver.request('/agents/api/approvals/' + pendingApproval, { cookie })).status, 404)
  assert.equal((await receiver.json('/agents/api/reviews', { cookie })).value.reviews.length, 0)
  assert.equal((await business.read(receiver, 'destination')).value.result?.isError, false)
  const feed = await (await business.feed(receiver, 'destination')).json()
  assert.deepEqual(feed.decisions.map(row => row.tool), ['plinth.jobs.list'])
}
