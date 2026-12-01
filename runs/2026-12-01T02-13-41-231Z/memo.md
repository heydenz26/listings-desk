# Listing Risk Memo — 0xcc194e1a843B658526D0D5C431f670028582Ae17

**Verdict: LIST WITH CONDITIONS** · Risk score: 30/100

- Run: 2026-12-01T02-13-41-231Z (2026-12-01T02:17:07.269Z)
- Network: telegraph-testnet (Ethereum Sepolia escrow, chain 11155111)
- Token: 0xcc194e1a843B658526D0D5C431f670028582Ae17
- Treasuries/deployers: 0x625923cEaf7f3297F357d91215B8A2Cb86634D07
- Social handle: elonmusk

## Findings (quoted from purchased Telegraph intelligence)

### onchain_token — ONCHAIN_METRIC_VERIFY_GENERAL — PARTIAL
Subject: 0xcc194e1a843B658526D0D5C431f670028582Ae17 · Miner: VerifyWire Onchain Metric Verify (id 7375) · Billed: $0.0100

```json
{
  "balance_gwei": 0,
  "address": "0xcc194e1a843B658526D0D5C431f670028582Ae17",
  "block": "26532195",
  "chain": "ethereum",
  "tx_count": null
}
```
Warnings: The response does not include: Transactions the address has sent up to that block (its nonce) | Sources returned conflicting information for: chain | Sources returned conflicting information for: confidence | Sources returned conflicting information for: status | Sources returned conflicting information for: summary
Receipt: 0xe36a80c5beac90f113939604ee9b54099b0f832dada1e7706043620e8957e32b (epoch 91)

### onchain_treasury_1 — ONCHAIN_METRIC_VERIFY_GENERAL — OK
Subject: 0x625923cEaf7f3297F357d91215B8A2Cb86634D07 · Miner: VerifyWire Onchain Metric Verify (id 7375) · Billed: $0.0100

```json
{
  "balance_gwei": 0,
  "address": "0x625923cEaf7f3297F357d91215B8A2Cb86634D07",
  "block": "26532195",
  "chain": "ethereum",
  "tx_count": 0
}
```
Warnings: Sources returned conflicting information for: chain | Sources returned conflicting information for: confidence | Sources returned conflicting information for: status | Sources returned conflicting information for: summary
Receipt: 0xcea4a78e67c10ef5ed3370b32f23c9af7bfeb66ec965473eb0b5a3f89e1b5f8d (epoch 91)

### sanctions_1 — SANCTIONS_SCREENING_MATCH_GENERAL — PARTIAL
Subject: 0x625923cEaf7f3297F357d91215B8A2Cb86634D07 · Miner: OpenSanctions EU FSF Index (id 78001) · Billed: $0.0100

```json
{
  "name": "eu_fsf",
  "matched": false,
  "matches": null,
  "lists": [
    "OFAC SDN (2026-11-23)",
    "US Consolidated Screening List (2026-11-30)",
    "UK Sanctions List (2026-11-26)",
    "EU Financial Sanctions (2026-11-27)",
    "UN Security Council Consolidated List (2026-11-29)"
  ],
  "match_score": 0
}
```
Warnings: Sources returned conflicting information for: lists ([OFAC SDN (2026-11-23) US Consolidated Screening List (2026-11-30) UK Sanctions List (2026-11-26) EU Financial Sanctions (2026-11-27) UN Security Council Consolidated List (2026-11-29)], [OFAC SDN OFAC Consolidated UN Security Council Chainalysis sanctions oracle], [US OFAC SDN and non-SDN Consolidated lists (published 2026-11-09) UN Security Council Consolidated List (published 2026-11-12) EU Consolidated Financial Sanctions List (published 2026-10-23) UK Sanctions List (published 2026-11-10)]) | Sources returned conflicting information for: name (eu_fsf, 0x625923cEaf7f3297F357d91215B8A2Cb86634D07, 0x625923ceaf7f3297f357d91215b8a2cb86634d07) | The response does not include: Matching sanctions-list entries | Sources returned conflicting information for: name | Sources returned conflicting information for: description | Sources returned conflicting information for: url | Sources returned conflicting information for: checksum | Sources returned conflicting information for: mime_type | Sources returned conflicting information for: mime_type_label | Sources returned conflicting information for: path | Sources returned conflicting information for: title | Some additional information was omitted from this response.
Receipt: 0xce168b2b9a6da79732c3121f7ec5ca2a0eb85cba8001315b92a33d8a7a6ed13d (epoch 91)

### social_bot — SOCIAL_BOT_DETECTION_GENERAL — PARTIAL
Subject: elonmusk · Miner: TxLens (id 9002) · Billed: $0.0100

```json
{
  "account": "elonmusk",
  "verdict": "likely_human",
  "bot_score": null,
  "signals": [
    "likely_human - the single word \"elonmusk\" suggests a personal interest or reference rather than the repetitive, patterned content typical of bots."
  ]
}
```
Warnings: Sources returned conflicting information for: verdict (likely_human, inconclusive) | The response does not include: Bot likelihood score from 0 to 1 | Sources returned conflicting information for: answer
Receipt: 0xec0825b65bd14d553efefe1583b81abf5658cb940f63c2ff2bbd02a9344cddbf (epoch 91)

### code_review — CODE_REVIEW_GENERAL — OK
Subject: 0xcc194e1a843B658526D0D5C431f670028582Ae17 · Miner: TxLens (id 9002) · Billed: $0.0100
Provenance: SAMPLE SNIPPET (token source not publicly fetchable — labeled sample, not the candidate's code)

```json
{
  "verdict": "Request changes",
  "findings": [
    "Missing `onlyOwner` modifier",
    "No `transfer` event",
    "No `mint` event",
    "No protection against overflows/underflows",
    "No `owner` initialization",
    "No `receive` or `fallback` functions",
    "Public `balances` mapping",
    "No `approve`/`allowance` mechanism",
    "No `decimals`, `name`, `symbol`",
    "No `nonReentrant` guard"
  ],
  "summary": "Request changes."
}
```
Receipt: 0x68322c0b28fe2db59e159af40ad0a37b608df81741e4b3e06177f6080cf665d0 (epoch 91)

### contract_audit — SMART_CONTRACT_AUDIT_GENERAL — PARTIAL
Subject: 0xcc194e1a843B658526D0D5C431f670028582Ae17 · Miner: openai (id openai) · Billed: $0.2600
Quality: WEAK — general-model fallback answer, no typed miner fields; not scored

```json
"I am sorry, but I cannot audit smart contracts in real-time. My capabilities do not include live interaction with blockchain networks or the execution of code on them. Therefore, I cannot directly analyze the smart contract at the provided address for reentrancy, access-control, or integer-overflow issues.\n\nTo get an audit, you would need to use specialized blockchain security auditing tools and services. These tools can analyze the contract's bytecode and source code (if available) to identify potential vulnerabilities."
```
Warnings: no miner could answer this, so it was answered by a general model

## Scoring notes
- onchain_token: partial on-chain answer (+5)
- sanctions_1: partial sanctions answer (+5)
- social_bot: no bot_score returned (+10 uncertainty)
- code_review: negative review verdict (+10)

## Cost line
**5 paid requests · total $0.0500 · 5 receipts · +1 unreceipted authorization(s) disclosed in the memo (not counted)**

Unreceipted authorizations (excluded from the total above):
- contract_audit (SMART_CONTRACT_AUDIT_GENERAL): billed $0.2600 / authorized $0.2600 — no miner receipt issued for this request (general-model fallback path); excluded from the paid-request total

## Signature
Memo hash (keccak256): 0xe41f65ef9c682f2d5753fd7d7a3dd8ea94ddc756621aa645f18155296796105a
Signer (desk wallet): 0x625923cEaf7f3297F357d91215B8A2Cb86634D07
Signature (personal_sign over the memo hash): 0x6961ea934b6f46f6d70958fc7d2b38a17d7b399dac7fe9bf4df4940ed83cb4d8460fd8e89f37eee85c713a2c7a5cc696fe2ccaae9ac93b7e32435bb1871c379f1b

_Testnet run. All funds are Sepolia test USDC; no real money moved. Findings are the purchased miners' answers, quoted verbatim — the desk adds no findings of its own._
