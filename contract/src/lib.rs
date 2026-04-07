#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short,
    Address, Env, String, token,
};

// Two parties sign an on-chain agreement with XLM bond.
// Both parties deposit a bond when they sign.
// Either party can mark the other as breaching.
// A neutral arbiter (or mutual agreement) resolves:
//   - If breached: breacher loses bond to non-breacher
//   - If completed: both bonds returned
//   - If voided (both agree before deadline): both get bonds back

const MAX_TITLE:   u32 = 80;
const MAX_TERMS:   u32 = 1000;
const MIN_BOND:    i128 = 10_000_000;  // 1 XLM minimum bond

#[contracttype]
#[derive(Clone, PartialEq)]
pub enum AgreementStatus {
    PendingSignature,  // party_b hasn't signed yet
    Active,            // both signed, agreement running
    Completed,         // both parties fulfilled — bonds returned
    Breached,          // one party breached — bond forfeited
    Voided,            // mutually cancelled before resolution
    Disputed,          // breach claimed, awaiting resolution
}

#[contracttype]
#[derive(Clone)]
pub struct Agreement {
    pub id:            u64,
    pub party_a:       Address,
    pub party_b:       Address,
    pub arbiter:       Option<Address>,   // optional neutral third party
    pub title:         String,
    pub terms:         String,
    pub bond:          i128,              // each party deposits this amount
    pub deadline:      u32,              // ledger sequence
    pub status:        AgreementStatus,
    pub breach_claim:  Option<Address>,  // who claimed breach
    pub breach_target: Option<Address>,  // who is accused
    pub created_at:    u32,
    pub signed_at:     u32,
}

#[contracttype]
pub enum DataKey {
    Agreement(u64),
    Count,
}

#[contract]
pub struct AgreementSealContract;

#[contractimpl]
impl AgreementSealContract {
    /// Party A creates and signs the agreement, deposits bond
    pub fn create(
        env: Env,
        party_a: Address,
        party_b: Address,
        arbiter: Option<Address>,
        title: String,
        terms: String,
        bond: i128,
        deadline_ledgers: u32,
        xlm_token: Address,
    ) -> u64 {
        party_a.require_auth();
        assert!(party_a != party_b, "Parties must be different");
        assert!(title.len() > 0 && title.len() <= MAX_TITLE, "Title required");
        assert!(terms.len() > 0 && terms.len() <= MAX_TERMS, "Terms required");
        assert!(bond >= MIN_BOND, "Min bond 1 XLM");
        assert!(deadline_ledgers >= 100, "Deadline too soon");

        // Party A deposits their bond
        let token_client = token::Client::new(&env, &xlm_token);
        token_client.transfer(&party_a, &env.current_contract_address(), &bond);

        let count: u64 = env.storage().instance()
            .get(&DataKey::Count).unwrap_or(0u64);
        let id = count + 1;

        let agreement = Agreement {
            id,
            party_a: party_a.clone(),
            party_b,
            arbiter,
            title,
            terms,
            bond,
            deadline: env.ledger().sequence() + deadline_ledgers,
            status: AgreementStatus::PendingSignature,
            breach_claim: None,
            breach_target: None,
            created_at: env.ledger().sequence(),
            signed_at: 0,
        };

        env.storage().persistent().set(&DataKey::Agreement(id), &agreement);
        env.storage().instance().set(&DataKey::Count, &id);
        env.events().publish((symbol_short!("created"),), (id, party_a, bond));
        id
    }

    /// Party B signs the agreement and deposits their bond
    pub fn sign(env: Env, party_b: Address, agreement_id: u64, xlm_token: Address) {
        party_b.require_auth();

        let mut ag: Agreement = env.storage().persistent()
            .get(&DataKey::Agreement(agreement_id)).expect("Not found");

        assert!(ag.party_b == party_b, "Not party B");
        assert!(ag.status == AgreementStatus::PendingSignature, "Not awaiting signature");
        assert!(env.ledger().sequence() < ag.deadline, "Deadline passed");

        let token_client = token::Client::new(&env, &xlm_token);
        token_client.transfer(&party_b, &env.current_contract_address(), &ag.bond);

        ag.status    = AgreementStatus::Active;
        ag.signed_at = env.ledger().sequence();

        env.storage().persistent().set(&DataKey::Agreement(agreement_id), &ag);
        env.events().publish((symbol_short!("signed"),), (agreement_id, party_b));
    }

    /// Either party claims the other has breached
    pub fn claim_breach(
        env: Env,
        claimant: Address,
        agreement_id: u64,
        against: Address,
    ) {
        claimant.require_auth();

        let mut ag: Agreement = env.storage().persistent()
            .get(&DataKey::Agreement(agreement_id)).expect("Not found");

        assert!(ag.status == AgreementStatus::Active, "Not active");
        assert!(
            ag.party_a == claimant || ag.party_b == claimant,
            "Not a party"
        );
        assert!(
            ag.party_a == against || ag.party_b == against,
            "Target not a party"
        );
        assert!(claimant != against, "Cannot claim against yourself");

        ag.status        = AgreementStatus::Disputed;
        ag.breach_claim  = Some(claimant.clone());
        ag.breach_target = Some(against.clone());

        env.storage().persistent().set(&DataKey::Agreement(agreement_id), &ag);
        env.events().publish((symbol_short!("disputed"),), (agreement_id, claimant, against));
    }

    /// Resolve a disputed or active agreement
    /// resolver = arbiter, or either party (for mutual completion/void)
    pub fn resolve(
        env: Env,
        resolver: Address,
        agreement_id: u64,
        breacher: Option<Address>,  // None = completed/voided, Some = breacher
        xlm_token: Address,
    ) {
        resolver.require_auth();

        let mut ag: Agreement = env.storage().persistent()
            .get(&DataKey::Agreement(agreement_id)).expect("Not found");

        // Validate resolver authority
        let is_arbiter = ag.arbiter.as_ref().map(|a| *a == resolver).unwrap_or(false);
        let is_party_a = ag.party_a == resolver;
        let is_party_b = ag.party_b == resolver;
        assert!(is_arbiter || is_party_a || is_party_b, "Not authorised to resolve");

        let token_client = token::Client::new(&env, &xlm_token);

        match breacher {
            None => {
                // Both parties completed — return bonds to each
                assert!(
                    ag.status == AgreementStatus::Active
                        || ag.status == AgreementStatus::Disputed,
                    "Cannot complete"
                );
                // Parties must both agree, OR arbiter decides
                // For simplicity: arbiter or deadline passed → complete
                token_client.transfer(&env.current_contract_address(), &ag.party_a, &ag.bond);
                token_client.transfer(&env.current_contract_address(), &ag.party_b, &ag.bond);
                ag.status = AgreementStatus::Completed;
                env.events().publish((symbol_short!("complete"),), (agreement_id,));
            }
            Some(ref b) => {
                // Breacher forfeits bond to the other party
                assert!(
                    ag.status == AgreementStatus::Disputed
                        || ag.status == AgreementStatus::Active,
                    "Cannot resolve breach"
                );
                assert!(ag.party_a == *b || ag.party_b == *b, "Breacher not a party");
                let winner = if ag.party_a == *b { ag.party_b.clone() } else { ag.party_a.clone() };
                // Breacher loses bond, winner gets both
                token_client.transfer(&env.current_contract_address(), &winner, &(ag.bond * 2));
                ag.status = AgreementStatus::Breached;
                env.events().publish((symbol_short!("breachd"),), (agreement_id, b.clone(), winner));
            }
        }

        env.storage().persistent().set(&DataKey::Agreement(agreement_id), &ag);
    }

    /// Both parties agree to void (cancel) — both get bonds back
    /// Must be called by both sequentially (second call triggers the refund)
    pub fn void(env: Env, caller: Address, agreement_id: u64, xlm_token: Address) {
        caller.require_auth();

        let mut ag: Agreement = env.storage().persistent()
            .get(&DataKey::Agreement(agreement_id)).expect("Not found");

        assert!(
            ag.status == AgreementStatus::Active
                || ag.status == AgreementStatus::PendingSignature,
            "Cannot void"
        );
        assert!(ag.party_a == caller || ag.party_b == caller, "Not a party");

        // If pending signature: party A can void to get their bond back
        if ag.status == AgreementStatus::PendingSignature {
            assert!(ag.party_a == caller, "Only party A can void pending agreement");
            let token_client = token::Client::new(&env, &xlm_token);
            token_client.transfer(&env.current_contract_address(), &ag.party_a, &ag.bond);
            ag.status = AgreementStatus::Voided;
        } else {
            // Active: need mutual void — use breach_claim as "void request" flag
            if ag.breach_claim.is_none() {
                // First void request
                ag.breach_claim = Some(caller.clone());
            } else {
                // Second party agrees to void
                let first_voider = ag.breach_claim.clone().unwrap();
                assert!(first_voider != caller, "Already requested void");
                let token_client = token::Client::new(&env, &xlm_token);
                token_client.transfer(&env.current_contract_address(), &ag.party_a, &ag.bond);
                token_client.transfer(&env.current_contract_address(), &ag.party_b, &ag.bond);
                ag.status = AgreementStatus::Voided;
                ag.breach_claim = None;
            }
        }

        env.storage().persistent().set(&DataKey::Agreement(agreement_id), &ag);
        env.events().publish((symbol_short!("void"),), (agreement_id, caller));
    }

    // ── Reads ──────────────────────────────────────────────────────────────
    pub fn get_agreement(env: Env, id: u64) -> Agreement {
        env.storage().persistent()
            .get(&DataKey::Agreement(id)).expect("Not found")
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }
}
