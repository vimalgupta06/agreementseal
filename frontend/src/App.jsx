import { useState, useEffect } from 'react'
import {
  connectWallet, createAgreement, signAgreement,
  claimBreach, resolveAgreement, voidAgreement,
  getAgreement, getAgreementCount,
  xlm, short, ledgersToTime, CONTRACT_ID,
} from './lib/stellar'

// ── Status badge ────────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  const map = {
    PendingSignature: { label: 'PENDING SIGNATURE', cls: 'sb-pending'  },
    Active:           { label: 'ACTIVE',             cls: 'sb-active'   },
    Completed:        { label: 'COMPLETED',           cls: 'sb-complete' },
    Breached:         { label: 'BREACHED',            cls: 'sb-breached' },
    Voided:           { label: 'VOIDED',              cls: 'sb-voided'   },
    Disputed:         { label: 'DISPUTED',            cls: 'sb-disputed' },
  }
  const s = map[status] || { label: status, cls: '' }
  return <span className={`status-badge ${s.cls}`}>{s.label}</span>
}

// ── Seal stamp SVG ──────────────────────────────────────────────────────────
function SealStamp({ status }) {
  const colours = {
    Completed: '#2d6a4f',
    Breached:  '#9b2226',
    Active:    '#1d3557',
    Voided:    '#6c757d',
    Disputed:  '#b5541b',
    PendingSignature: '#495057',
  }
  const labels = {
    Completed: 'FULFILLED',
    Breached:  'BREACHED',
    Active:    'SEALED',
    Voided:    'VOID',
    Disputed:  'DISPUTED',
    PendingSignature: 'PENDING',
  }
  const color = colours[status] || '#495057'
  const label = labels[status] || status

  return (
    <svg width="90" height="90" viewBox="0 0 90 90" className="seal-svg">
      <circle cx="45" cy="45" r="42" fill="none" stroke={color} strokeWidth="3" opacity="0.8"/>
      <circle cx="45" cy="45" r="36" fill="none" stroke={color} strokeWidth="1" opacity="0.5"/>
      {Array.from({length:12},(_,i)=>{
        const a=(i*30)*Math.PI/180
        return <line key={i}
          x1={45+36*Math.sin(a)} y1={45-36*Math.cos(a)}
          x2={45+42*Math.sin(a)} y2={45-42*Math.cos(a)}
          stroke={color} strokeWidth="1.5" opacity="0.6"
        />
      })}
      <text x="45" y="42" textAnchor="middle" fill={color}
        fontSize="9" fontWeight="700" letterSpacing="1" fontFamily="'Source Code Pro', monospace">
        AGREEMENT
      </text>
      <text x="45" y="54" textAnchor="middle" fill={color}
        fontSize="11" fontWeight="700" letterSpacing="2" fontFamily="'Source Code Pro', monospace">
        {label}
      </text>
      <text x="45" y="65" textAnchor="middle" fill={color}
        fontSize="8" opacity="0.6" fontFamily="'Source Code Pro', monospace">
        STELLAR
      </text>
    </svg>
  )
}

// ── Agreement card ─────────────────────────────────────────────────────────
function AgreementCard({ ag, wallet, currentLedger, onAction }) {
  const [expanded, setExpanded] = useState(false)
  const [busy,     setBusy]     = useState(false)

  const isPartyA   = wallet && ag.party_a?.toString() === wallet
  const isPartyB   = wallet && ag.party_b?.toString() === wallet
  const isArbiter  = wallet && ag.arbiter?.toString() === wallet
  const ledgersLeft = Math.max(0, Number(ag.deadline) - currentLedger)
  const myCounterparty = isPartyA ? ag.party_b : (isPartyB ? ag.party_a : null)

  const handle = async (fn, msg) => {
    setBusy(true)
    try {
      const hash = await fn()
      onAction({ ok: true, msg, hash, refresh: true })
    } catch (e) { onAction({ ok: false, msg: e.message }) }
    finally { setBusy(false) }
  }

  return (
    <div className={`ag-card ag-${ag.status?.toLowerCase()}`}>
      <div className="ag-header" onClick={() => setExpanded(e => !e)}>
        <div className="ag-header-left">
          <StatusBadge status={ag.status} />
          <div className="ag-id">#{ag.id?.toString().padStart(4,'0')}</div>
        </div>
        <SealStamp status={ag.status} />
        <div className="ag-toggle">{expanded ? '▲' : '▼'}</div>
      </div>

      <h3 className="ag-title">{ag.title}</h3>

      <div className="ag-parties">
        <div className="ag-party">
          <span className="ap-role">PARTY A</span>
          <span className="ap-addr">{short(ag.party_a)}{isPartyA && ' (you)'}</span>
        </div>
        <div className="ag-vs">⟷</div>
        <div className="ag-party">
          <span className="ap-role">PARTY B</span>
          <span className="ap-addr">{short(ag.party_b)}{isPartyB && ' (you)'}</span>
        </div>
        {ag.arbiter && (
          <div className="ag-party ag-arbiter">
            <span className="ap-role">ARBITER</span>
            <span className="ap-addr">{short(ag.arbiter)}{isArbiter && ' (you)'}</span>
          </div>
        )}
      </div>

      <div className="ag-bond-row">
        <div className="abr-item">
          <span className="abr-label">BOND EACH</span>
          <span className="abr-val">{xlm(ag.bond)} XLM</span>
        </div>
        <div className="abr-item">
          <span className="abr-label">TOTAL LOCKED</span>
          <span className="abr-val">
            {ag.status === 'PendingSignature' ? xlm(ag.bond) : xlm(Number(ag.bond)*2)} XLM
          </span>
        </div>
        <div className="abr-item">
          <span className="abr-label">DEADLINE</span>
          <span className="abr-val">{ledgersToTime(ledgersLeft)}</span>
        </div>
      </div>

      {expanded && (
        <div className="ag-terms-block">
          <div className="ag-terms-label">AGREEMENT TERMS</div>
          <div className="ag-terms-text">{ag.terms}</div>
        </div>
      )}

      {ag.status === 'Disputed' && ag.breach_claim && (
        <div className="ag-dispute-notice">
          ⚠ {short(ag.breach_claim)} alleges breach by {short(ag.breach_target)}
        </div>
      )}

      {/* ── Actions ── */}
      {wallet && (
        <div className="ag-actions">
          {/* Party B signs */}
          {ag.status === 'PendingSignature' && isPartyB && (
            <button className="btn-ag-sign" disabled={busy}
              onClick={() => handle(
                () => signAgreement(wallet, ag.id, Number(ag.bond) / 10_000_000),
                'Agreement signed! Both parties bound.'
              )}>
              {busy ? 'Signing…' : `✍ Sign & Deposit ${xlm(ag.bond)} XLM`}
            </button>
          )}

          {/* Active actions */}
          {ag.status === 'Active' && (isPartyA || isPartyB) && (
            <>
              <button className="btn-ag-complete" disabled={busy}
                onClick={() => handle(
                  () => resolveAgreement(wallet, ag.id, null),
                  'Agreement marked complete. Bonds returned.'
                )}>
                {busy ? '…' : '✓ Mark Complete'}
              </button>
              <button className="btn-ag-breach" disabled={busy}
                onClick={() => handle(
                  () => claimBreach(wallet, ag.id, myCounterparty?.toString()),
                  'Breach claimed. Awaiting resolution.'
                )}>
                {busy ? '…' : '⚠ Claim Breach'}
              </button>
              <button className="btn-ag-void" disabled={busy}
                onClick={() => handle(
                  () => voidAgreement(wallet, ag.id),
                  'Void requested. Counterparty must confirm.'
                )}>
                {busy ? '…' : '✗ Request Void'}
              </button>
            </>
          )}

          {/* Arbiter resolves dispute */}
          {ag.status === 'Disputed' && isArbiter && (
            <div className="arbiter-actions">
              <div className="aa-label">ARBITER — RESOLVE DISPUTE</div>
              <button className="btn-ag-resolve-complete" disabled={busy}
                onClick={() => handle(
                  () => resolveAgreement(wallet, ag.id, null),
                  'Resolved: no breach. Bonds returned.'
                )}>
                {busy ? '…' : 'No Breach — Return Bonds'}
              </button>
              <button className="btn-ag-resolve-a" disabled={busy}
                onClick={() => handle(
                  () => resolveAgreement(wallet, ag.id, ag.party_a?.toString()),
                  'Resolved: Party A breached.'
                )}>
                {busy ? '…' : 'Party A Breached'}
              </button>
              <button className="btn-ag-resolve-b" disabled={busy}
                onClick={() => handle(
                  () => resolveAgreement(wallet, ag.id, ag.party_b?.toString()),
                  'Resolved: Party B breached.'
                )}>
                {busy ? '…' : 'Party B Breached'}
              </button>
            </div>
          )}

          {/* Party A voids pending */}
          {ag.status === 'PendingSignature' && isPartyA && (
            <button className="btn-ag-void" disabled={busy}
              onClick={() => handle(
                () => voidAgreement(wallet, ag.id),
                'Agreement cancelled. Bond refunded.'
              )}>
              {busy ? '…' : '✗ Cancel & Refund Bond'}
            </button>
          )}
        </div>
      )}

      {/* Outcome banners */}
      {ag.status === 'Completed' && (
        <div className="outcome-banner ob-complete">
          ✓ Agreement fulfilled. Both bonds returned.
        </div>
      )}
      {ag.status === 'Breached' && (
        <div className="outcome-banner ob-breached">
          ⚠ Breach confirmed. Forfeited bond transferred to non-breaching party.
        </div>
      )}
      {ag.status === 'Voided' && (
        <div className="outcome-banner ob-voided">
          Agreement voided by mutual consent.
        </div>
      )}
    </div>
  )
}

// ── Create agreement form ──────────────────────────────────────────────────
function CreateForm({ wallet, onCreated }) {
  const [partyB,   setPartyB]   = useState('')
  const [arbiter,  setArbiter]  = useState('')
  const [title,    setTitle]    = useState('')
  const [terms,    setTerms]    = useState('')
  const [bond,     setBond]     = useState('5')
  const [days,     setDays]     = useState('30')
  const [busy,     setBusy]     = useState(false)
  const [err,      setErr]      = useState('')

  const ledgers = Math.round(parseFloat(days || 1) * 17_280)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const hash = await createAgreement(
        wallet, partyB, arbiter || null,
        title, terms, parseFloat(bond), ledgers
      )
      onCreated(hash)
    } catch (e) { setErr(e.message) }
    finally { setBusy(false) }
  }

  return (
    <form className="create-form" onSubmit={handleSubmit}>
      <div className="cf-seal-header">
        <div className="cfsh-line"/>
        <span className="cfsh-title">NEW AGREEMENT</span>
        <div className="cfsh-line"/>
      </div>

      <div className="cf-field">
        <label>AGREEMENT TITLE</label>
        <input value={title} onChange={e => setTitle(e.target.value)}
          placeholder="e.g. Freelance Development Contract"
          maxLength={80} required disabled={busy} />
      </div>

      <div className="cf-field">
        <label>TERMS & CONDITIONS</label>
        <textarea value={terms} onChange={e => setTerms(e.target.value)}
          placeholder="Describe the obligations of each party, deliverables, timeline, and any penalty conditions…"
          maxLength={1000} rows={6} required disabled={busy} />
        <span className="cf-chars">{terms.length}/1000</span>
      </div>

      <div className="cf-field">
        <label>PARTY B ADDRESS</label>
        <input value={partyB} onChange={e => setPartyB(e.target.value)}
          placeholder="G… — the other signing party"
          required disabled={busy} />
      </div>

      <div className="cf-field">
        <label>ARBITER ADDRESS (optional)</label>
        <input value={arbiter} onChange={e => setArbiter(e.target.value)}
          placeholder="G… — neutral third party to resolve disputes"
          disabled={busy} />
      </div>

      <div className="cf-row">
        <div className="cf-field">
          <label>BOND PER PARTY (XLM)</label>
          <div className="bond-presets">
            {['1','5','10','25','50'].map(v => (
              <button key={v} type="button"
                className={`bp-btn ${bond === v ? 'bp-active' : ''}`}
                onClick={() => setBond(v)}>{v}</button>
            ))}
          </div>
          <input type="number" min="1" step="0.1"
            value={bond} onChange={e => setBond(e.target.value)}
            className="bond-custom" required disabled={busy} />
        </div>
        <div className="cf-field">
          <label>DEADLINE</label>
          <div className="dur-row">
            {['7','14','30','60','90'].map(d => (
              <button key={d} type="button"
                className={`dur-btn ${days === d ? 'dur-active' : ''}`}
                onClick={() => setDays(d)}>{d}d</button>
            ))}
          </div>
          <span className="cf-hint">≈ {ledgers.toLocaleString()} ledgers</span>
        </div>
      </div>

      <div className="cf-bond-note">
        You deposit <strong>{bond} XLM</strong> when creating. Party B deposits <strong>{bond} XLM</strong> when signing.
        Total locked: <strong>{(parseFloat(bond||0)*2).toFixed(2)} XLM</strong>.
        Breach forfeits your bond to the other party.
      </div>

      {err && <p className="cf-err">{err}</p>}

      <button type="submit" className="btn-create-ag"
        disabled={busy || !title || !partyB || !terms}>
        {!wallet ? 'Connect wallet first'
          : busy ? 'Signing…'
          : `✍ Create & Deposit ${bond} XLM Bond`}
      </button>
    </form>
  )
}

// ── Main ───────────────────────────────────────────────────────────────────
export default function App() {
  const [wallet,        setWallet]        = useState(null)
  const [agreements,    setAgreements]    = useState([])
  const [agCount,       setAgCount]       = useState(0)
  const [currentLedger, setCurrentLedger] = useState(0)
  const [loading,       setLoading]       = useState(true)
  const [tab,           setTab]           = useState('browse')
  const [lookupId,      setLookupId]      = useState('')
  const [lookupResult,  setLookupResult]  = useState(null)
  const [toast,         setToast]         = useState(null)

  const loadData = async () => {
    setLoading(true)
    try {
      const count = await getAgreementCount()
      setAgCount(count)
      const ids = []
      for (let i = count; i >= Math.max(1, count - 5); i--) ids.push(i)
      const loaded = await Promise.allSettled(ids.map(id => getAgreement(id)))
      setAgreements(loaded.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value))
      try {
        const resp = await fetch(
          (import.meta.env.VITE_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org').trim(),
          { method:'POST', headers:{'Content-Type':'application/json'},
            body: JSON.stringify({jsonrpc:'2.0',id:1,method:'getLedgers',params:{limit:1}}) }
        ).then(r => r.json())
        if (resp.result?.ledgers?.[0]?.sequence) setCurrentLedger(resp.result.ledgers[0].sequence)
      } catch {}
    } catch {}
    setLoading(false)
  }

  useEffect(() => { loadData() }, [])

  const handleConnect = async () => {
    try { setWallet(await connectWallet()) }
    catch (e) { showToast(false, e.message) }
  }

  const showToast = (ok, msg, hash) => {
    setToast({ ok, msg, hash })
    setTimeout(() => setToast(null), 6000)
  }

  const handleAction = ({ ok, msg, hash, refresh }) => {
    showToast(ok, msg, hash)
    if (ok && refresh) loadData()
  }

  const handleCreated = (hash) => {
    showToast(true, 'Agreement created! Awaiting Party B signature.', hash)
    setTab('browse')
    loadData()
  }

  const handleLookup = async (e) => {
    e.preventDefault()
    try {
      const ag = await getAgreement(parseInt(lookupId))
      setLookupResult(ag)
    } catch { showToast(false, 'Agreement not found') }
  }

  return (
    <div className="app">
      {/* ── Header ── */}
      <header className="header">
        <div className="brand">
          <div className="brand-seal">§</div>
          <div>
            <div className="brand-name">AgreementSeal</div>
            <div className="brand-sub">on-chain contracts · stellar · soroban</div>
          </div>
        </div>

        <div className="header-stats">
          <div className="hs"><span className="hs-n">{agCount}</span><span className="hs-l">AGREEMENTS</span></div>
        </div>

        <div className="header-right">
          {wallet
            ? <div className="wallet-pill"><span className="wdot"/>{short(wallet)}</div>
            : <button className="btn-connect" onClick={handleConnect}>Connect Wallet</button>
          }
        </div>
      </header>

      {/* ── Tab bar ── */}
      <div className="tab-bar">
        {[
          { id:'browse', label:'Agreements'   },
          { id:'create', label:'+ New'        },
          { id:'lookup', label:'Look Up'      },
        ].map(t => (
          <button key={t.id}
            className={`tab-btn ${tab === t.id ? 'tab-active' : ''}`}
            onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button className="tab-refresh" onClick={loadData}>↻</button>
        <a className="tab-contract"
          href={`https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`}
          target="_blank" rel="noreferrer">Contract ↗</a>
      </div>

      {/* ── Toast ── */}
      {toast && (
        <div className={`toast ${toast.ok ? 'toast-ok' : 'toast-err'}`}>
          <span>{toast.msg}</span>
          {toast.hash && (
            <a href={`https://stellar.expert/explorer/testnet/tx/${toast.hash}`}
              target="_blank" rel="noreferrer" className="toast-link">TX ↗</a>
          )}
        </div>
      )}

      <main className="main">
        {tab === 'browse' && (
          loading ? (
            <div className="loading-state">
              <div className="ls-seal">§</div>
              <p>Loading agreements…</p>
            </div>
          ) : agreements.length === 0 ? (
            <div className="empty-state">
              <div className="es-seal">§</div>
              <div className="es-title">No agreements yet.</div>
              <button className="btn-first" onClick={() => setTab('create')}>
                Create First Agreement
              </button>
            </div>
          ) : (
            <div className="ag-list">
              {agreements.map(ag => (
                <AgreementCard key={ag.id?.toString()} ag={ag}
                  wallet={wallet} currentLedger={currentLedger}
                  onAction={handleAction} />
              ))}
            </div>
          )
        )}

        {tab === 'create' && (
          <div className="form-wrap">
            {!wallet ? (
              <div className="connect-prompt">
                <div className="cp-seal">§</div>
                <h2 className="cp-title">Seal agreements on-chain.</h2>
                <p className="cp-sub">Create binding two-party agreements backed by XLM bonds. Breach and your bond is forfeited. Fulfil and both bonds are returned. Disputes resolved by an arbiter.</p>
                <button className="btn-connect-lg" onClick={handleConnect}>Connect Freighter</button>
              </div>
            ) : (
              <CreateForm wallet={wallet} onCreated={handleCreated} />
            )}
          </div>
        )}

        {tab === 'lookup' && (
          <div className="form-wrap">
            <form className="lookup-form" onSubmit={handleLookup}>
              <input type="number" min="1"
                value={lookupId} onChange={e => setLookupId(e.target.value)}
                placeholder="Agreement ID" className="lookup-input" required />
              <button type="submit" className="btn-lookup">Look Up</button>
            </form>
            {lookupResult && (
              <AgreementCard ag={lookupResult} wallet={wallet}
                currentLedger={currentLedger} onAction={handleAction} />
            )}
          </div>
        )}
      </main>

      <footer className="footer">
        <span>AgreementSeal · Stellar Testnet · Soroban</span>
        <a href={`https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`}
          target="_blank" rel="noreferrer">Contract ↗</a>
      </footer>
    </div>
  )
}
