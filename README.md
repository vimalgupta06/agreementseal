# AgreementSeal

On-chain two-party contracts with XLM bond enforcement. Both parties deposit a bond when signing. Fulfil the agreement and both bonds return. Breach and your bond is forfeited to the other party. Disputes are settled by an optional arbiter address.

## Live Links

| | |
|---|---|
| **Frontend** | `https://agreementseal.vercel.app` |
| **Contract** | `https://stellar.expert/explorer/testnet/contract/CC5TPW7KMPIPRJZ4FU6WVCNRP2QRETXNJ5N5VIOS6YIPNCEEAA5C3UZY` |

## Agreement Lifecycle

```
PendingSignature → (Party B signs) → Active
                                        ↓
                    ┌───────────────────┼───────────────────┐
                    ▼                   ▼                   ▼
                Completed           Disputed             Voided
             (bonds returned)    (arbiter resolves)   (bonds returned)
                                        ↓
                                    Breached
                               (bond forfeited)
```

## Contract Functions

```rust
create(party_a, party_b, arbiter?, title, terms, bond, deadline_ledgers, xlm_token) -> u64
sign(party_b, agreement_id, xlm_token)              // party B deposits bond
claim_breach(claimant, agreement_id, against)        // → Disputed
resolve(resolver, agreement_id, breacher?, xlm_token) // arbiter or parties
void(caller, agreement_id, xlm_token)               // mutual cancel
get_agreement(id) -> Agreement
count() -> u64
```

## Stack

| Layer | Tech |
|---|---|
| Contract | Rust + Soroban SDK v22 |
| Network | Stellar Testnet |
| Frontend | React 18 + Vite |
| Wallet | Freighter API 6.0.1 |
| Stellar SDK | 14.6.1 |
| Hosting | Vercel |

## Run Locally

```bash
chmod +x scripts/deploy.sh && ./scripts/deploy.sh
cd frontend && npm install && npm run dev
```
