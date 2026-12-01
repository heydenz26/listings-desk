# Listings Desk

**An autonomous token-listing risk agent.** Give it a token contract, the
project's treasury/deployer addresses, and a social handle. The desk *buys* a
diligence set from the [Telegraph](https://telegraphprotocol.com) network —
through the official Telegraph MCP server, paid from an on-chain escrow, one
receipt per purchase — then synthesizes a **wallet-signed listing risk memo**
whose every finding quotes the purchased intelligence.

Built for the **Telegraph Hackathon Season II**, Apps & Agents track,
**Mission 01 — Exchange** (the organizers' own worked example: an autonomous
listings desk that runs paid audit / concentration / sanctions / bot checks
and issues a signed listing risk memo with a cost line). Entrant: heydenz
(GitHub `heydenz26`, who has starred `telegraphprotocol/bounties` as the rules
require). *Disclosure: this project was built for that hackathon and its
prize incentive.*

> **Network: Telegraph TESTNET** (Ethereum Sepolia, chain 11155111). All
> funds are test USDC. No real money moves anywhere in this project.

## What a run does

1. **On-chain metrics** — `ONCHAIN_METRIC_VERIFY` for the token address and
   each treasury (native balance / transaction count at a stated mainnet
   block, quoted exactly as the miner returns it).
2. **Sanctions screening** — `SANCTIONS_SCREENING_MATCH` for each
   treasury/deployer (the intent takes a *name*; the desk screens the address
   string verbatim, plus any entity names you pass, and the memo records
   precisely what was screened).
3. **Social bot detection** — `SOCIAL_BOT_DETECTION` on the project handle.
4. **Code review** — `CODE_REVIEW` on the token's verified source if it is
   publicly fetchable (Sourcify), otherwise on a **clearly labeled sample
   snippet** — the memo states which one was used.
5. **Contract audit** — `SMART_CONTRACT_AUDIT` as a plain-language ask. This
   intent declares no typed answer fields; see Limitations — its answers are
   labeled and never scored.

Checks run **sequentially** under a **hard per-run spend cap (default
$2.50)**. A check that fails, times out, or returns an empty answer is marked
**INSUFFICIENT EVIDENCE** and downgrades the verdict — the desk never
fabricates a finding. The memo carries a verdict
(**LIST / LIST WITH CONDITIONS / REJECT**), a transparent risk score, the
per-check findings quoted verbatim, and a **cost line**. The memo JSON is
hashed (keccak256) and signed with the desk wallet (`personal_sign`); anyone
can re-verify it (see below).

## Quickstart

### Prerequisites

- Node.js 20+
- The official Telegraph MCP server does the wallet/routing/payment work:
  `npx -y @telegraphprotocol/telegraph-protocol-mcp`
- A Telegraph testnet wallet. First run of the MCP setup creates one at
  `~/.telegraph/wallet.json` (keep it private; the desk reads the key from
  that file and never prints it).

### Fund the escrow (testnet only)

Asks are paid from the Telegraph escrow contract
(`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` on Sepolia):

1. Get a little Sepolia ETH for gas (any Sepolia faucet).
2. Get test USDC for the test token
   `0xcc194e1a843B658526D0D5C431f670028582Ae17` — it has a **public mint**:
   call `mint(yourWallet, amount)` (6 decimals).
3. Deposit into escrow, either with the MCP's own flow
   (`npx -y @telegraphprotocol/telegraph-protocol-mcp fund`) or directly:
   `USDC.approve(escrow, amount)` then `escrow.depositUSDC(amount)`.
4. Keep **≥ $1.50** in escrow: each ask authorizes up to $0.26 while it runs,
   and an ask is refused (402) if the escrow cannot cover its authorization.
   This desk's working escrow holds ~$5.40.

### Run it

```bash
node src/desk.cjs run \
  --token 0xcc194e1a843B658526D0D5C431f670028582Ae17 \
  --treasury 0x625923cEaf7f3297F357d91215B8A2Cb86634D07 \
  --handle elonmusk
```

Optional: `--treasury` ×3 max, `--screen-name "Entity Name"` (repeatable),
`--repo URL`, `--cap 2.50`, `--block N` (anchor block for on-chain checks).

Expected console output (from the shipped sample run):

```
[desk] run 2026-12-01T02-13-41-231Z — escrow spendable before: 5.32 USDC
[check] onchain_token (ONCHAIN_METRIC_VERIFY_GENERAL) -> PARTIAL | billed $0.0100
[check] onchain_treasury_1 (ONCHAIN_METRIC_VERIFY_GENERAL) -> OK | billed $0.0100
[check] sanctions_1 (SANCTIONS_SCREENING_MATCH_GENERAL) -> PARTIAL | billed $0.0100
[check] social_bot (SOCIAL_BOT_DETECTION_GENERAL) -> PARTIAL | billed $0.0100
[check] code_review (CODE_REVIEW_GENERAL) -> OK | billed $0.0100
[check] contract_audit (SMART_CONTRACT_AUDIT_GENERAL) -> OK | billed $0.2600 (see memo: unreceipted)
[desk] VERDICT: LIST WITH CONDITIONS | risk 30/100 | 5 paid requests · total $0.0500 · 5 receipts
```

### Outputs & verification

Each run writes `runs/<timestamp>/`:

- `memo.md` / `memo.json` — the signed listing risk memo
- `index.json` — every check matched to its receipt hash, epoch and miner
- `checks/*.json` — the raw MCP responses (receipts included)
- `input.json` — the exact run input

`evidence.html` (repo root) renders the latest run's checks ↔ receipts.

Verify a memo — recomputes the hash, recovers the signer from the signature,
and cross-checks the cost line against the receipted purchases:

```bash
node src/desk.cjs verify runs/2026-12-01T02-13-41-231Z
# stored memo_hash : 0xe41f65ef… (MATCH) · recovered signer (MATCH) · receipted total (MATCH)
```

## Costs (observed on testnet, 1 Dec 2026)

| Check | Intent | Billed |
|---|---|---|
| On-chain metric | `ONCHAIN_METRIC_VERIFY_GENERAL` | $0.01 |
| Sanctions screening | `SANCTIONS_SCREENING_MATCH_GENERAL` | $0.01 |
| Social bot detection | `SOCIAL_BOT_DETECTION_GENERAL` | $0.01 |
| Code review | `CODE_REVIEW_GENERAL` | $0.01 |
| Contract audit | `SMART_CONTRACT_AUDIT_GENERAL` | no miner receipt (see below) |

A full memo costs **$0.05 in receipted purchases**. A failed ask is never
billed. The node's own limits also apply (per-ask authorization $0.26, daily
spend cap on the escrow account).

## Known limitations (honest list)

- **`SMART_CONTRACT_AUDIT` has no typed answer format.** In our runs no miner
  produced a structured audit; the ask fell back to a general model that
  *declined to audit* ("I cannot audit smart contracts in real-time…"). The
  desk labels this check **WEAK — general-model fallback**, never scores it,
  and caps the verdict because of it. Worse, that fallback path authorized
  $0.26 **without issuing a miner receipt** — the memo discloses it under
  `unreceipted_authorizations` and excludes it from the paid-request total.
- **`ONCHAIN_METRIC_VERIFY` reads mainnet native balance / tx count only**
  (ethereum/polygon/arbitrum). It does **not** measure ERC-20 holder
  concentration; the desk quotes what it returns and claims nothing more.
- **Sanctions screening takes a name, not an address.** The desk screens the
  treasury address string verbatim (and any `--screen-name` entities). In the
  sample, the miner reported `matched: false, match_score: 0` against OFAC
  SDN, US CSL, UK, EU FSF and UN lists — for the string it was given.
- **Partial answers are common.** Miners often omit declared fields (e.g. no
  `bot_score` from social bot detection). Partial checks are labeled PARTIAL
  and add uncertainty points to the risk score instead of being rounded up
  to findings.
- **The sample candidate is a test token on Sepolia**, screened as a worked
  example. Its code was not publicly verified, so the code review ran on a
  labeled sample snippet — exactly the fallback a reviewer can reproduce.
- Testnet ≠ production: no real listing decision should be made from this
  desk's output.

## Architecture

- `src/mcp-client.cjs` — transport. Spawns the official Telegraph MCP server
  over stdio and speaks newline-delimited JSON-RPC, keeping one session per
  run. Adapted from this project's spike driver (`mcp-drive.cjs`).
- `src/desk.cjs` — the agent: input handling, sequential capped purchases,
  per-check status/quality labeling, transparent risk scoring, memo
  synthesis, keccak256 + `personal_sign` signing, evidence writer, and the
  `verify` command.
- Reused components (disclosed per the rules): the official
  `@telegraphprotocol/telegraph-protocol-mcp` server (the supported
  Telegraph interface — routing, escrow payment, receipts) and `viem`
  (wallet signing only).

## Who this is for

Listing teams at spot/derivatives venues repeat this diligence by hand for
every candidate token — analyst-days per listing. The desk compresses the
mechanical first pass into ~4 minutes and $0.05 of purchased, receipted
intelligence, with a signed memo a human reviewer can audit line by line.
That is the paid-per-memo product shape; this build is its testnet proof.

## License

MIT — see `LICENSE`.
