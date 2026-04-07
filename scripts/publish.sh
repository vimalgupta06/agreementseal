#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
gh repo create agreementseal --public \
  --description "AgreementSeal — Two-party on-chain contracts with XLM bond. Breach and forfeit. Stellar Soroban." \
  --source "${ROOT}" --remote origin --push
ENV="${ROOT}/frontend/.env"
CONTRACT_ID=$(grep VITE_CONTRACT_ID "$ENV" | cut -d= -f2 | tr -d '[:space:]')
XLM_TOKEN=$(grep VITE_XLM_TOKEN "$ENV" | cut -d= -f2 | tr -d '[:space:]')
USER=$(gh api user -q .login)
gh secret set VITE_CONTRACT_ID --body "$CONTRACT_ID" --repo "$USER/agreementseal"
gh secret set VITE_XLM_TOKEN   --body "$XLM_TOKEN"   --repo "$USER/agreementseal"
cd "${ROOT}/frontend" && vercel --prod --yes
echo "✓ AgreementSeal published!"
