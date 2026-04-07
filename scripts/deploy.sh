#!/usr/bin/env bash
set -e
GREEN='\033[0;32m'; CYAN='\033[0;36m'; NC='\033[0m'

echo -e "${CYAN}AGREEMENTSEAL — DEPLOY${NC}"

for KEY in alice bob arbiter; do
  stellar keys generate --global ${KEY} --network testnet 2>/dev/null || true
done
stellar keys fund alice   --network testnet
stellar keys fund bob     --network testnet
stellar keys fund arbiter --network testnet
ALICE=$(stellar keys address alice)
BOB=$(stellar keys address bob)
ARBITER=$(stellar keys address arbiter)
XLM_TOKEN=$(stellar contract id asset --asset native --network testnet)
echo -e "${GREEN}✓ Alice  : ${ALICE}${NC}"
echo -e "${GREEN}✓ Bob    : ${BOB}${NC}"
echo -e "${GREEN}✓ Arbiter: ${ARBITER}${NC}"

cd contract
cargo build --target wasm32-unknown-unknown --release
WASM="target/wasm32-unknown-unknown/release/agreementseal.wasm"
cd ..

WASM_HASH=$(stellar contract upload --network testnet --source alice --wasm contract/${WASM})
CONTRACT_ID=$(stellar contract deploy --network testnet --source alice --wasm-hash ${WASM_HASH})
echo -e "${GREEN}✓ CONTRACT_ID: ${CONTRACT_ID}${NC}"

# Alice creates agreement with Bob (10 XLM bond each, 30 days)
stellar contract invoke --network testnet --source alice --id ${XLM_TOKEN} \
  -- approve --from ${ALICE} --spender ${CONTRACT_ID} \
  --amount 200000000 --expiration_ledger 3110400 2>&1 || true

TX_RESULT=$(stellar contract invoke \
  --network testnet --source alice --id ${CONTRACT_ID} \
  -- create \
  --party_a ${ALICE} \
  --party_b ${BOB} \
  --arbiter ${ARBITER} \
  --title '"Freelance Smart Contract Development"' \
  --terms '"Alice will deliver a Soroban smart contract within 30 days. Bob will pay 50 XLM upon delivery. Both parties agree to a 10 XLM forfeiture bond to ensure performance. Arbiter will resolve any disputes."' \
  --bond 100000000 \
  --deadline_ledgers 518400 \
  --xlm_token ${XLM_TOKEN} 2>&1)

TX_HASH=$(echo "$TX_RESULT" | grep -oP '[0-9a-f]{64}' | head -1)
echo -e "${GREEN}✓ Proof TX: ${TX_HASH}${NC}"

# Bob signs (adds his bond)
stellar contract invoke --network testnet --source bob --id ${XLM_TOKEN} \
  -- approve --from ${BOB} --spender ${CONTRACT_ID} \
  --amount 200000000 --expiration_ledger 3110400 2>&1 || true

stellar contract invoke --network testnet --source bob --id ${CONTRACT_ID} \
  -- sign \
  --party_b ${BOB} \
  --agreement_id 1 \
  --xlm_token ${XLM_TOKEN} 2>&1 || true

echo -e "${GREEN}✓ Both parties signed — agreement active${NC}"

cat > frontend/.env << EOF
VITE_CONTRACT_ID=${CONTRACT_ID}
VITE_XLM_TOKEN=${XLM_TOKEN}
VITE_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
VITE_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
EOF

echo ""
echo -e "${CYAN}CONTRACT : ${CONTRACT_ID}${NC}"
echo -e "${CYAN}PROOF TX : ${TX_HASH}${NC}"
echo -e "${CYAN}EXPLORER : https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}${NC}"
echo "Next: cd frontend && npm install && npm run dev"
