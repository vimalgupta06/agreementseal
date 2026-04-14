# AgreementSeal

On-chain two-party contracts with XLM bond enforcement. Both parties deposit a bond when signing. Fulfil the agreement and both bonds return. Breach and your bond is forfeited to the other party. Disputes are settled by an optional arbiter address.

## Live Links

| | |
|---|---|
| **Frontend** | `https://agreementseal.vercel.app` |
| **Contract** | `https://stellar.expert/explorer/testnet/contract/CBNP7KRAU7EGHW25DEQITQDD5F5J7X5VLY525QYDE6MMEUK4OMQ5PG33` |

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

## Why This Project Matters

This project turns a familiar real-world workflow into a verifiable on-chain primitive on Stellar: transparent state transitions, user-authenticated actions, and deterministic outcomes.

## Architecture

- **Smart Contract Layer**: Soroban contract enforces business rules, authorization, and state transitions.
- **Client Layer**: React + Vite frontend handles wallet UX, transaction composition, and real-time status views.
- **Wallet/Auth Layer**: Freighter signs every state-changing action so operations are attributable and non-repudiable.
- **Infra Layer**: Stellar Testnet + Soroban RPC for execution; Vercel for frontend hosting.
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



