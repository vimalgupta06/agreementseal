import * as StellarSdk from '@stellar/stellar-sdk'
import { isConnected, getPublicKey, signTransaction } from '@stellar/freighter-api'

const CONTRACT_ID = (import.meta.env.VITE_CONTRACT_ID       || '').trim()
const XLM_TOKEN   = (import.meta.env.VITE_XLM_TOKEN         || '').trim()
const NET         = (import.meta.env.VITE_NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015').trim()
const RPC_URL     = (import.meta.env.VITE_SOROBAN_RPC_URL   || 'https://soroban-testnet.stellar.org').trim()
const DUMMY       = StellarSdk.Keypair.random().publicKey()

export const rpc = new StellarSdk.rpc.Server(RPC_URL)

export async function connectWallet() {
  if (!(await isConnected())) throw new Error('Freighter not installed.')
  return await getPublicKey()
}

async function sendTx(publicKey, op) {
  const account = await rpc.getAccount(publicKey)
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE, networkPassphrase: NET,
  }).addOperation(op).setTimeout(60).build()
  const sim = await rpc.simulateTransaction(tx)
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error)
  const prepared = StellarSdk.rpc.assembleTransaction(tx, sim).build()
  const signedXdr = await signTransaction(prepared.toXDR(), { networkPassphrase: NET, network: 'TESTNET' })
  const signed = StellarSdk.TransactionBuilder.fromXDR(signedXdr, NET)
  const sent = await rpc.sendTransaction(signed)
  return pollTx(sent.hash)
}

async function pollTx(hash) {
  for (let i = 0; i < 30; i++) {
    const r = await rpc.getTransaction(hash)
    if (r.status === 'SUCCESS') return hash
    if (r.status === 'FAILED')  throw new Error('Transaction failed on-chain')
    await new Promise(r => setTimeout(r, 2000))
  }
  throw new Error('Transaction timed out')
}

async function readContract(op) {
  const dummy = new StellarSdk.Account(DUMMY, '0')
  const tx = new StellarSdk.TransactionBuilder(dummy, {
    fee: StellarSdk.BASE_FEE, networkPassphrase: NET,
  }).addOperation(op).setTimeout(30).build()
  const sim = await rpc.simulateTransaction(tx)
  return StellarSdk.scValToNative(sim.result.retval)
}

async function approveXlm(publicKey, stroops) {
  return sendTx(publicKey, new StellarSdk.Contract(XLM_TOKEN).call(
    'approve',
    StellarSdk.Address.fromString(publicKey).toScVal(),
    StellarSdk.Address.fromString(CONTRACT_ID).toScVal(),
    new StellarSdk.XdrLargeInt('i128', BigInt(stroops)).toI128(),
    // Keep allowance valid on long-lived testnet deployments.
    StellarSdk.xdr.ScVal.scvU32(3_110_400),
  ))
}

const tc = () => new StellarSdk.Contract(CONTRACT_ID)

export async function createAgreement(partyA, partyB, arbiter, title, terms, bondXlm, deadlineLedgers) {
  const bond = Math.ceil(bondXlm * 10_000_000)
  const arbiterVal = arbiter
    ? StellarSdk.Address.fromString(arbiter).toScVal()
    : StellarSdk.xdr.ScVal.scvVoid()
  await approveXlm(partyA, bond)
  return sendTx(partyA, tc().call(
    'create',
    StellarSdk.Address.fromString(partyA).toScVal(),
    StellarSdk.Address.fromString(partyB).toScVal(),
    arbiterVal,
    StellarSdk.xdr.ScVal.scvString(title),
    StellarSdk.xdr.ScVal.scvString(terms),
    new StellarSdk.XdrLargeInt('i128', BigInt(bond)).toI128(),
    StellarSdk.xdr.ScVal.scvU32(deadlineLedgers),
    StellarSdk.Address.fromString(XLM_TOKEN).toScVal(),
  ))
}

export async function signAgreement(partyB, agreementId, bondXlm) {
  const bond = Math.ceil(bondXlm * 10_000_000)
  await approveXlm(partyB, bond)
  return sendTx(partyB, tc().call(
    'sign',
    StellarSdk.Address.fromString(partyB).toScVal(),
    StellarSdk.xdr.ScVal.scvU64(new StellarSdk.xdr.Uint64(BigInt(agreementId))),
    StellarSdk.Address.fromString(XLM_TOKEN).toScVal(),
  ))
}

export async function claimBreach(claimant, agreementId, against) {
  return sendTx(claimant, tc().call(
    'claim_breach',
    StellarSdk.Address.fromString(claimant).toScVal(),
    StellarSdk.xdr.ScVal.scvU64(new StellarSdk.xdr.Uint64(BigInt(agreementId))),
    StellarSdk.Address.fromString(against).toScVal(),
  ))
}

export async function resolveAgreement(resolver, agreementId, breacher) {
  const breacherVal = breacher
    ? StellarSdk.Address.fromString(breacher).toScVal()
    : StellarSdk.xdr.ScVal.scvVoid()
  return sendTx(resolver, tc().call(
    'resolve',
    StellarSdk.Address.fromString(resolver).toScVal(),
    StellarSdk.xdr.ScVal.scvU64(new StellarSdk.xdr.Uint64(BigInt(agreementId))),
    breacherVal,
    StellarSdk.Address.fromString(XLM_TOKEN).toScVal(),
  ))
}

export async function voidAgreement(caller, agreementId) {
  return sendTx(caller, tc().call(
    'void',
    StellarSdk.Address.fromString(caller).toScVal(),
    StellarSdk.xdr.ScVal.scvU64(new StellarSdk.xdr.Uint64(BigInt(agreementId))),
    StellarSdk.Address.fromString(XLM_TOKEN).toScVal(),
  ))
}

export async function getAgreement(id) {
  try {
    return await readContract(tc().call(
      'get_agreement',
      StellarSdk.xdr.ScVal.scvU64(new StellarSdk.xdr.Uint64(BigInt(id)))
    ))
  } catch { return null }
}

export async function getAgreementCount() {
  try { return Number(await readContract(tc().call('count'))) }
  catch { return 0 }
}

export const xlm   = s => (Number(s) / 10_000_000).toFixed(2)
export const short = a => a ? `${a.toString().slice(0,5)}…${a.toString().slice(-4)}` : '—'
export function ledgersToTime(ledgers) {
  const s = ledgers * 5
  if (s <= 0)    return 'Expired'
  if (s < 3600)  return `${Math.floor(s/60)}m`
  if (s < 86400) return `${Math.floor(s/3600)}h`
  return `${Math.floor(s/86400)}d`
}
export { CONTRACT_ID }
