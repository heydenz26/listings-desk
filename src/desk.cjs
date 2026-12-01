// Listings Desk — an autonomous token-listing risk agent.
//
// Mission 01 (Exchange), Telegraph Hackathon Season II, Apps & Agents track.
//
// Given a token contract, its treasury/deployer addresses and a social
// handle, the desk BUYS a diligence set from the Telegraph network through
// the official MCP server (escrow-paid, receipt per purchase), then
// synthesizes a wallet-signed listing risk memo whose every finding quotes
// the purchased intelligence. Checks that fail or come back empty are
// marked INSUFFICIENT EVIDENCE and downgrade the verdict — the desk never
// fabricates a finding.
//
// Usage:
//   node src/desk.cjs run --token 0x... --treasury 0x... [--treasury 0x...]
//       --handle somehandle [--screen-name "Entity Name"] [--repo URL]
//       [--cap 2.50] [--out DIR]
//   node src/desk.cjs verify runs/<run-dir>
//
// Network: Telegraph TESTNET (Ethereum Sepolia escrow). Test funds only.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { McpClient } = require('./mcp-client.cjs');

// viem is used ONLY for wallet signing (personal_sign) and is the same
// library the project's funding scripts use. Resolve locally first, then
// via the workspace package the spike scripts used.
let viem, viemAccounts;
try { viem = require('viem'); viemAccounts = require('viem/accounts'); } catch {
  const { createRequire } = require('module');
  const r = createRequire('/home/hatch/workspace/taskmarket/package.json');
  viem = r('viem'); viemAccounts = r('viem/accounts');
}
const { keccak256, toHex, recoverMessageAddress } = viem;
const { privateKeyToAccount } = viemAccounts;

const WALLET_FILE = process.env.TELEGRAPH_WALLET_FILE || '/home/hatch/.telegraph/wallet.json';
const DEFAULT_CAP_USD = 2.50;
const SAMPLE_CODE = [
  '// SAMPLE SNIPPET — used only because the token contract source could not',
  '// be fetched from a public explorer. This is NOT the candidate token\'s code.',
  'contract SampleToken {',
  '  mapping(address => uint256) public balances;',
  '  address public owner;',
  '  function transfer(address to, uint256 amount) external {',
  '    require(balances[msg.sender] >= amount, "insufficient");',
  '    balances[msg.sender] -= amount;',
  '    balances[to] += amount;',
  '  }',
  '  function mint(address to, uint256 amount) external {',
  '    require(msg.sender == owner, "not owner");',
  '    balances[to] += amount;',
  '  }',
  '}',
].join('\n');

// ---------------------------------------------------------------- args ----
function parseArgs(argv) {
  const args = { treasury: [], screenName: [], cap: DEFAULT_CAP_USD };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--token') args.token = argv[++i];
    else if (a === '--treasury') args.treasury.push(argv[++i]);
    else if (a === '--handle') args.handle = argv[++i];
    else if (a === '--screen-name') args.screenName.push(argv[++i]);
    else if (a === '--repo') args.repo = argv[++i];
    else if (a === '--cap') args.cap = parseFloat(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--block') args.block = parseInt(argv[++i], 10);
  }
  return args;
}

function loadWallet() {
  const w = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
  const key = w.privateKey || w.key || w.secretKey;
  if (!key) throw new Error('no private key field in wallet file');
  const acct = privateKeyToAccount(key);
  return { address: acct.address, account: acct };
}

async function latestMainnetBlock() {
  const res = await fetch('https://ethereum-rpc.publicnode.com', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
  });
  const j = await res.json();
  return parseInt(j.result, 16);
}

// Try to fetch verified contract source from Sourcify (testnets + mainnet).
async function fetchContractSource(address) {
  for (const chainId of [11155111, 84532, 1, 8453]) {
    try {
      const res = await fetch(`https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=sources`, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const j = await res.json();
      if (j.sources && Object.keys(j.sources).length) {
        const first = Object.values(j.sources)[0];
        if (first && first.content) return { chainId, source: first.content };
      }
    } catch { /* try next chain */ }
  }
  return null;
}

// ------------------------------------------------------------- scoring ----
function fieldMissing(fstatus, field) {
  return fstatus && fstatus[field] && fstatus[field] !== 'ok';
}

function scoreChecks(checks) {
  let score = 0;
  const notes = [];
  for (const c of checks) {
    if (c.status === 'insufficient') { notes.push(`${c.id}: insufficient evidence (no score contribution)`); continue; }
    const a = c.answer || {};
    if (c.intent === 'SANCTIONS_SCREENING_MATCH_GENERAL') {
      if (a.matched === true) { score += 70; notes.push(`${c.id}: SANCTIONS MATCH (+70)`); }
      else if (c.status === 'partial') { score += 5; notes.push(`${c.id}: partial sanctions answer (+5)`); }
    } else if (c.intent === 'SOCIAL_BOT_DETECTION_GENERAL') {
      if (typeof a.bot_score === 'number') {
        if (a.bot_score >= 0.7) { score += 30; notes.push(`${c.id}: bot_score ${a.bot_score} (+30)`); }
        else if (a.bot_score >= 0.4) { score += 15; notes.push(`${c.id}: bot_score ${a.bot_score} (+15)`); }
      } else if (typeof a.verdict === 'string' && /bot|inauthentic|automated/i.test(a.verdict) && !/human/i.test(a.verdict)) {
        score += 30; notes.push(`${c.id}: bot-like verdict without score (+30)`);
      } else { score += 10; notes.push(`${c.id}: no bot_score returned (+10 uncertainty)`); }
    } else if (c.intent === 'CODE_REVIEW_GENERAL') {
      const text = JSON.stringify(a).toLowerCase();
      const crit = (text.match(/critical/g) || []).length;
      const high = (text.match(/"high"|high severity/g) || []).length;
      const add = Math.min(30, crit * 15) + Math.min(20, high * 10);
      if (add) { score += add; notes.push(`${c.id}: severity findings (+${add})`); }
      if (typeof a.verdict === 'string' && /reject|changes|fail/i.test(a.verdict)) { score += 10; notes.push(`${c.id}: negative review verdict (+10)`); }
    } else if (c.intent === 'ONCHAIN_METRIC_VERIFY_GENERAL') {
      if (c.status === 'partial') { score += 5; notes.push(`${c.id}: partial on-chain answer (+5)`); }
    }
    // SMART_CONTRACT_AUDIT contributes no score: its answers are untyped
    // (see README limitations). A weak audit caps the verdict instead.
  }
  return { score: Math.min(100, score), notes };
}

function decideVerdict(checks, score) {
  const sanctionsHit = checks.some((c) => c.intent === 'SANCTIONS_SCREENING_MATCH_GENERAL' && c.answer && c.answer.matched === true);
  const anyNotOk = checks.some((c) => c.status !== 'ok');
  if (sanctionsHit || score >= 50) return 'REJECT';
  if (score >= 25 || anyNotOk) return 'LIST WITH CONDITIONS';
  return 'LIST';
}

// ---------------------------------------------------------------- run -----
async function runDesk(args) {
  if (!args.token) throw new Error('--token is required');
  if (!args.handle) throw new Error('--handle is required');
  if (args.treasury.length < 1 || args.treasury.length > 3) throw new Error('provide 1-3 --treasury addresses');

  const wallet = loadWallet();
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const outRoot = args.out || path.join(__dirname, '..', 'runs');
  const runDir = path.join(outRoot, runId);
  fs.mkdirSync(path.join(runDir, 'checks'), { recursive: true });

  const input = {
    token: args.token, treasuries: args.treasury, handle: args.handle,
    repo: args.repo || null, screen_names: args.screenName,
    network: 'telegraph-testnet (Ethereum Sepolia escrow, chain 11155111)',
    cap_usd: args.cap, desk_wallet: wallet.address,
  };
  fs.writeFileSync(path.join(runDir, 'input.json'), JSON.stringify(input, null, 2));

  const client = new McpClient();
  await client.init();
  const acctBefore = await client.account().catch(() => null);
  console.log(`[desk] run ${runId} — escrow spendable before: ${acctBefore ? acctBefore.escrow.spendable_usdc : '?'} USDC`);

  const checks = [];
  let spent = 0;
  const capHit = () => spent >= args.cap;

  async function doCheck(id, intent, subject, params, question) {
    if (capHit()) {
      const c = { id, intent, subject, status: 'insufficient', reason: `per-run spend cap $${args.cap} reached before this check`, billed_usd: 0, miner: null, receipt: null, answer: null, warnings: [] };
      checks.push(c); console.log(`[check] ${id}: SKIPPED (cap) -> INSUFFICIENT EVIDENCE`);
      return c;
    }
    const t0 = Date.now();
    let r;
    try { r = await client.ask(intent, params, question); } catch (e) { r = { ok: false, error: e.message, billedUsd: 0, raw: null }; }
    const latency = Date.now() - t0;
    spent += r.billedUsd || 0;
    const c = {
      id, intent, subject, latency_ms: latency,
      billed_usd: r.billedUsd || 0, cost_usd: r.costUsd || 0,
      authorized_usd: r.authorizedUsd !== undefined ? r.authorizedUsd : null,
      miner: r.miner || null, receipt: r.receipt || null,
      answer: r.answer !== undefined ? r.answer : null,
      field_status: r.fieldStatus || null, warnings: r.warnings || [],
      status: 'ok', reason: null,
    };
    if (!r.ok) {
      c.status = 'insufficient';
      c.reason = 'ask failed: ' + (r.error || 'unknown error');
    } else {
      // partial = some declared answer fields missing
      if (c.field_status && Object.values(c.field_status).some((v) => v !== 'ok')) c.status = 'partial';
      if (c.answer === null || (typeof c.answer === 'object' && Object.keys(c.answer).length === 0)) {
        c.status = 'insufficient'; c.reason = 'miner returned an empty answer';
      }
    }
    checks.push(c);
    fs.writeFileSync(path.join(runDir, 'checks', id + '.json'), JSON.stringify(r.raw || r, null, 2));
    console.log(`[check] ${id} (${intent}) -> ${c.status.toUpperCase()} | billed $${c.billed_usd.toFixed(4)} | run total $${spent.toFixed(4)} / cap $${args.cap}`);
    return c;
  }

  // 1) On-chain metrics (this intent reads ethereum/polygon/arbitrum mainnet
  //    native balance / tx_count at a stated block — quoted as returned).
  let block = args.block;
  if (!block) {
    try { block = (await latestMainnetBlock()) - 10; } catch { block = null; }
  }
  if (block) {
    await doCheck('onchain_token', 'ONCHAIN_METRIC_VERIFY_GENERAL', args.token,
      { address: args.token, block, chain: 'ethereum', metric: 'balance' },
      `What was the native balance of ${args.token} at block ${block} on ethereum?`);
    for (let i = 0; i < args.treasury.length; i++) {
      await doCheck('onchain_treasury_' + (i + 1), 'ONCHAIN_METRIC_VERIFY_GENERAL', args.treasury[i],
        { address: args.treasury[i], block, chain: 'ethereum', metric: 'tx_count' },
        `What was the transaction count of ${args.treasury[i]} at block ${block} on ethereum?`);
    }
  } else {
    checks.push({ id: 'onchain_token', intent: 'ONCHAIN_METRIC_VERIFY_GENERAL', subject: args.token, status: 'insufficient', reason: 'could not read a mainnet block height to anchor the query', billed_usd: 0, miner: null, receipt: null, answer: null, warnings: [] });
  }

  // 2) Sanctions screening — the intent takes a NAME. We screen each
  //    treasury/deployer address string exactly as given, plus any explicit
  //    entity names provided. The memo records precisely what was screened.
  const subjects = [...args.treasury.map((t) => ({ label: 'treasury ' + t, value: t })), ...args.screenName.map((n) => ({ label: 'entity name', value: n }))];
  for (let i = 0; i < subjects.length; i++) {
    await doCheck('sanctions_' + (i + 1), 'SANCTIONS_SCREENING_MATCH_GENERAL', subjects[i].value,
      { name: subjects[i].value },
      `Screen "${subjects[i].value}" (${subjects[i].label}) against the OFAC, EU and UN consolidated sanctions lists and report any matches.`);
  }

  // 3) Social bot detection on the project handle.
  await doCheck('social_bot', 'SOCIAL_BOT_DETECTION_GENERAL', args.handle,
    { account: args.handle },
    `Is the social account ${args.handle} automated or inauthentic? Check posting cadence, follower-graph clustering and coordination signals.`);

  // 4) Code review — token source if publicly fetchable, else labeled sample.
  const fetched = await fetchContractSource(args.token);
  const codeUsed = fetched ? fetched.source.slice(0, 3000) : SAMPLE_CODE;
  const codeProvenance = fetched ? `verified source from Sourcify (chain ${fetched.chainId}), truncated to 3000 chars` : 'SAMPLE SNIPPET (token source not publicly fetchable — labeled sample, not the candidate\'s code)';
  const codeCheck = await doCheck('code_review', 'CODE_REVIEW_GENERAL', args.token,
    { code: codeUsed },
    'Review this smart-contract code for design, correctness and maintainability problems. List findings in severity order.');
  codeCheck.provenance = codeProvenance;

  // 5) Smart contract audit — plain-language ask; the intent declares no
  //    params and no typed answer fields, so a general-model fallback answer
  //    is possible. Such answers are labeled WEAK and never scored.
  const auditCheck = await doCheck('contract_audit', 'SMART_CONTRACT_AUDIT_GENERAL', args.token,
    {},
    `Audit the smart contract at address ${args.token} for reentrancy, access-control and integer-overflow issues. Report the most severe findings.`);
  auditCheck.quality = 'typed-miner-answer';
  if (auditCheck.status !== 'insufficient') {
    const fallbackWarn = (auditCheck.warnings || []).some((w) => /fallback|general model/i.test(w));
    if (!auditCheck.receipt || auditCheck.field_status === null || typeof auditCheck.answer === 'string' || fallbackWarn) {
      auditCheck.quality = 'WEAK — general-model fallback answer, no typed miner fields; not scored';
      if (auditCheck.status === 'ok') auditCheck.status = 'partial';
    }
  }

  const acctAfter = await client.account().catch(() => null);
  client.close();
  console.log(`[desk] escrow spendable after: ${acctAfter ? acctAfter.escrow.spendable_usdc : '?'} USDC`);

  // ------------------------------------------------------------ memo ----
  const { score, notes } = scoreChecks(checks);
  const verdict = decideVerdict(checks, score);
  // Cost accounting counts ONLY purchases that produced a node receipt.
  // A receipt-less authorization (observed on the general-model fallback
  // path: budget authorized, no miner, no receipt) is disclosed separately
  // and never counted as a paid request.
  const receipts = checks.filter((c) => c.receipt).map((c) => ({
    check: c.id, receipt_hash: c.receipt.receipt_hash, epoch_id: c.receipt.epoch_id,
    miner_id: c.receipt.miner, amount_uusdc: c.receipt.amount_uusdc,
  }));
  const totalBilled = checks.filter((c) => c.receipt).reduce((s, c) => s + (c.billed_usd || 0), 0);
  const unreceipted = checks.filter((c) => !c.receipt && ((c.billed_usd || 0) > 0 || (c.authorized_usd || 0) > 0)).map((c) => ({
    check: c.id, intent: c.intent, billed_usd: c.billed_usd || 0, authorized_usd: c.authorized_usd || 0,
    note: 'no miner receipt issued for this request (general-model fallback path); excluded from the paid-request total',
  }));
  let costLine = `${receipts.length} paid requests · total $${totalBilled.toFixed(4)} · ${receipts.length} receipts`;
  if (unreceipted.length) costLine += ` · +${unreceipted.length} unreceipted authorization(s) disclosed in the memo (not counted)`;

  const memoBody = {
    memo_version: 1,
    run_id: runId,
    generated_at: new Date().toISOString(),
    app: 'Listings Desk (Telegraph Hackathon Season II, Apps & Agents, Mission 01 Exchange)',
    network: input.network,
    input,
    verdict,
    risk_score: score,
    scoring_notes: notes,
    checks: checks.map((c) => ({
      id: c.id, intent: c.intent, subject: c.subject, status: c.status,
      reason: c.reason || null, quality: c.quality || null, provenance: c.provenance || null,
      miner: c.miner, billed_usd: c.billed_usd, answer: c.answer,
      warnings: c.warnings || [],
      receipt_hash: c.receipt ? c.receipt.receipt_hash : null,
      epoch_id: c.receipt ? c.receipt.epoch_id : null,
    })),
    cost_line: costLine,
    total_billed_usd: Number(totalBilled.toFixed(6)),
    unreceipted_authorizations: unreceipted,
    receipts,
  };
  const canonical = JSON.stringify(memoBody);
  const memoHash = keccak256(toHex(canonical));
  const signature = await wallet.account.signMessage({ message: memoHash });
  const memo = { ...memoBody, memo_hash: memoHash, signature, signer: wallet.address, signature_scheme: 'personal_sign(keccak256(canonical memo JSON))' };

  fs.writeFileSync(path.join(runDir, 'memo.json'), JSON.stringify(memo, null, 2));
  fs.writeFileSync(path.join(runDir, 'memo.md'), renderMemoMd(memo));
  const index = {
    run_id: runId, verdict, risk_score: score, total_billed_usd: memo.total_billed_usd,
    memo_hash: memoHash, signer: wallet.address,
    checks: checks.map((c) => ({
      check: c.id, intent: c.intent, subject: c.subject, status: c.status,
      miner: c.miner, receipt_hash: c.receipt ? c.receipt.receipt_hash : null,
      epoch_id: c.receipt ? c.receipt.epoch_id : null, amount_uusdc: c.receipt ? c.receipt.amount_uusdc : null,
      settlement: c.receipt ? c.receipt.settlement : null, billed_usd: c.billed_usd,
    })),
  };
  fs.writeFileSync(path.join(runDir, 'index.json'), JSON.stringify(index, null, 2));
  fs.writeFileSync(path.join(__dirname, '..', 'evidence.html'), renderEvidenceHtml(memo, index));

  console.log(`[desk] VERDICT: ${verdict} | risk ${score}/100 | ${memo.cost_line}`);
  console.log(`[desk] memo hash ${memoHash} signed by ${wallet.address}`);
  console.log(`[desk] run written to ${runDir}`);
  return { runDir, memo, index };
}

// ------------------------------------------------------------ rendering ---
function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function renderMemoMd(m) {
  const lines = [];
  lines.push(`# Listing Risk Memo — ${m.input.token}`);
  lines.push('');
  lines.push(`**Verdict: ${m.verdict}** · Risk score: ${m.risk_score}/100`);
  lines.push('');
  lines.push(`- Run: ${m.run_id} (${m.generated_at})`);
  lines.push(`- Network: ${m.network}`);
  lines.push(`- Token: ${m.input.token}`);
  lines.push(`- Treasuries/deployers: ${m.input.treasuries.join(', ')}`);
  lines.push(`- Social handle: ${m.input.handle}`);
  if (m.input.repo) lines.push(`- Repo: ${m.input.repo}`);
  lines.push('');
  lines.push('## Findings (quoted from purchased Telegraph intelligence)');
  for (const c of m.checks) {
    lines.push('');
    lines.push(`### ${c.id} — ${c.intent} — ${c.status.toUpperCase()}`);
    lines.push(`Subject: ${c.subject}${c.miner ? ` · Miner: ${c.miner}` : ''} · Billed: $${(c.billed_usd || 0).toFixed(4)}`);
    if (c.reason) lines.push(`Reason: ${c.reason}`);
    if (c.quality) lines.push(`Quality: ${c.quality}`);
    if (c.provenance) lines.push(`Provenance: ${c.provenance}`);
    if (c.answer !== null && c.answer !== undefined) {
      lines.push('');
      lines.push('```json');
      lines.push(JSON.stringify(c.answer, null, 2));
      lines.push('```');
    }
    if (c.warnings && c.warnings.length) lines.push(`Warnings: ${c.warnings.join(' | ')}`);
    if (c.receipt_hash) lines.push(`Receipt: ${c.receipt_hash} (epoch ${c.epoch_id})`);
  }
  lines.push('');
  lines.push('## Scoring notes');
  for (const n of m.scoring_notes) lines.push(`- ${n}`);
  lines.push('');
  lines.push('## Cost line');
  lines.push(`**${m.cost_line}**`);
  if (m.unreceipted_authorizations && m.unreceipted_authorizations.length) {
    lines.push('');
    lines.push('Unreceipted authorizations (excluded from the total above):');
    for (const u of m.unreceipted_authorizations) lines.push(`- ${u.check} (${u.intent}): billed $${u.billed_usd.toFixed(4)} / authorized $${u.authorized_usd.toFixed(4)} — ${u.note}`);
  }
  lines.push('');
  lines.push('## Signature');
  lines.push(`Memo hash (keccak256): ${m.memo_hash}`);
  lines.push(`Signer (desk wallet): ${m.signer}`);
  lines.push(`Signature (personal_sign over the memo hash): ${m.signature}`);
  lines.push('');
  lines.push('_Testnet run. All funds are Sepolia test USDC; no real money moved. Findings are the purchased miners\' answers, quoted verbatim — the desk adds no findings of its own._');
  return lines.join('\n') + '\n';
}

function renderEvidenceHtml(m, index) {
  const rows = index.checks.map((c) => `<tr><td>${esc(c.check)}</td><td>${esc(c.intent)}</td><td>${esc(c.status)}</td><td>${esc(c.miner || '—')}</td><td>${esc(c.receipt_hash || '—')}</td><td>${esc(c.epoch_id === null || c.epoch_id === undefined ? '—' : c.epoch_id)}</td><td>$${(c.billed_usd || 0).toFixed(4)}</td></tr>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Listings Desk — Evidence</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;max-width:1100px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.4rem .6rem;font-size:.85rem;word-break:break-all}code{background:#f2f2f2;padding:.1rem .3rem}</style>
</head><body>
<h1>Listings Desk — run evidence</h1>
<p>Run <code>${esc(m.run_id)}</code> · Verdict <strong>${esc(m.verdict)}</strong> · Risk ${m.risk_score}/100 · ${esc(m.cost_line)}</p>
<p>Network: ${esc(m.network)}. Every row below is one paid Telegraph request; the receipt hash is the
node-issued receipt for that purchase, settled against the desk's escrow in the stated epoch.
Raw responses are in <code>runs/${esc(m.run_id)}/checks/</code>; the signed memo is <code>runs/${esc(m.run_id)}/memo.json</code>.</p>
<table><thead><tr><th>Check</th><th>Intent</th><th>Status</th><th>Miner</th><th>Receipt hash</th><th>Epoch</th><th>Billed</th></tr></thead>
<tbody>${rows}</tbody></table>
<p>Memo hash (keccak256): <code>${esc(m.memo_hash)}</code><br>
Signer: <code>${esc(m.signer)}</code><br>
Signature: <code>${esc(m.signature)}</code></p>
<p>Verify: <code>node src/desk.cjs verify runs/${esc(m.run_id)}</code> recomputes the memo hash and recovers the signer from the signature.</p>
</body></html>
`;
}

// -------------------------------------------------------------- verify ----
async function verifyRun(dir) {
  const memo = JSON.parse(fs.readFileSync(path.join(dir, 'memo.json'), 'utf8'));
  const { memo_hash, signature, signer, ...rest } = memo;
  // Rebuild the canonical body: memo.json was written as {...body, memo_hash,
  // signature, signer, signature_scheme} — strip the signature block fields.
  const { signature_scheme, ...bodyNoScheme } = rest;
  const canonical = JSON.stringify(bodyNoScheme);
  const hash = keccak256(toHex(canonical));
  const recovered = await recoverMessageAddress({ message: memo_hash, signature });
  console.log('stored memo_hash :', memo_hash);
  console.log('recomputed hash  :', hash, hash === memo_hash ? '(MATCH)' : '(MISMATCH)');
  console.log('recovered signer :', recovered);
  console.log('memo signer      :', signer, recovered.toLowerCase() === signer.toLowerCase() ? '(MATCH)' : '(MISMATCH)');
  // Cross-check the cost line against receipts in index.json: the memo total
  // must equal the sum of billed amounts over checks that carry a receipt.
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const sum = index.checks.filter((c) => c.receipt_hash).reduce((s, c) => s + (c.billed_usd || 0), 0);
  console.log('sum of receipted billed:', sum.toFixed(6), '| memo total:', memo.total_billed_usd, Math.abs(sum - memo.total_billed_usd) < 1e-9 ? '(MATCH)' : '(MISMATCH)');
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === 'verify') {
    await verifyRun(process.argv[3]);
    return;
  }
  if (cmd === 'run') {
    await runDesk(parseArgs(process.argv.slice(3)));
    return;
  }
  console.log('Usage: node src/desk.cjs run --token 0x.. --treasury 0x.. --handle name [--screen-name "Name"] [--repo URL] [--cap 2.50]');
  console.log('       node src/desk.cjs verify runs/<run-dir>');
  process.exit(1);
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
