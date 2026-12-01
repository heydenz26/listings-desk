// Listings Desk — MCP transport layer.
//
// Spawns the official Telegraph MCP server (@telegraphprotocol/telegraph-protocol-mcp)
// over stdio and speaks JSON-RPC to it, keeping ONE server session alive for a
// whole desk run so the diligence asks run sequentially against the same
// escrow-funded wallet.
//
// Adapted from the spike driver `mcp-drive.cjs` written for this project
// (same newline-delimited JSON-RPC framing, generalized into a reusable
// client class with per-call timeouts). The MCP server itself is the
// supported Telegraph interface: it holds the wallet, routes each ask to the
// best-ranked miner for the intent, pays from escrow, and returns receipts.
'use strict';

const { spawn } = require('child_process');

class McpClient {
  constructor(opts = {}) {
    this.pkg = opts.package || '@telegraphprotocol/telegraph-protocol-mcp';
    this.proc = null;
    this.buf = '';
    this.pending = new Map();
    this.nextId = 1;
  }

  start() {
    this.proc = spawn('npx', ['-y', this.pkg], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    this.proc.stdout.on('data', (d) => {
      this.buf += d.toString();
      let idx;
      while ((idx = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, idx).trim();
        this.buf = this.buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            this.pending.get(msg.id)(msg);
            this.pending.delete(msg.id);
          }
        } catch { /* ignore non-JSON lines */ }
      }
    });
    this.proc.stderr.on('data', (d) => {
      if (process.env.DESK_DEBUG) process.stderr.write('[mcp] ' + d.toString());
    });
  }

  rpc(method, params, timeoutMs = 240000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('rpc timeout: ' + method));
      }, timeoutMs);
      this.pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async init() {
    this.start();
    await this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'listings-desk', version: '1.0.0' },
    });
    await this.rpc('notifications/initialized', {});
  }

  // Returns the MCP tool result; content[0].text is a JSON string for
  // Telegraph tools. Throws only on transport failure.
  async callTool(name, args, timeoutMs) {
    const r = await this.rpc('tools/call', { name, arguments: args }, timeoutMs);
    return r.result;
  }

  async ask(intent, params, question) {
    const args = { intent, params: params || {} };
    if (question) args.question = question;
    const result = await this.callTool('telegraph_ask', args);
    return parseAskResult(result);
  }

  async account() {
    const result = await this.callTool('telegraph_account', {});
    try { return JSON.parse(result.content[0].text); } catch { return null; }
  }

  close() {
    try { this.proc.kill(); } catch { /* already gone */ }
  }
}

// Normalize an MCP telegraph_ask result into a stable shape.
// A paid, answered ask carries: answer, miner, result_shape, field_status,
// cost_usd, payment{billed_usd, receipt{...}}, warnings.
// A refused ask returns {status, error} (e.g. 402 insufficient escrow) and
// is never billed.
function parseAskResult(result) {
  const out = {
    ok: false, error: null, answer: null, miner: null, resultShape: null,
    fieldStatus: null, costUsd: 0, billedUsd: 0, receipt: null,
    warnings: [], raw: result || null,
  };
  if (!result || !Array.isArray(result.content) || !result.content[0] || typeof result.content[0].text !== 'string') {
    out.error = 'malformed MCP result';
    return out;
  }
  let body;
  try { body = JSON.parse(result.content[0].text); } catch {
    out.error = 'unparseable MCP result text';
    return out;
  }
  out.body = body;
  if (body.error || (typeof body.status === 'number' && body.status >= 400)) {
    out.error = (body.error || ('status ' + body.status));
    out.status = body.status || null;
    return out;
  }
  if (result.isError) {
    out.error = 'MCP tool error';
    return out;
  }
  out.ok = true;
  out.answer = body.answer !== undefined ? body.answer : null;
  out.miner = body.miner || null;
  out.resultShape = body.result_shape || null;
  out.fieldStatus = body.field_status || null;
  out.costUsd = typeof body.cost_usd === 'number' ? body.cost_usd : 0;
  if (body.payment) {
    out.billedUsd = typeof body.payment.billed_usd === 'number' ? body.payment.billed_usd : out.costUsd;
    out.authorizedUsd = typeof body.payment.authorized_usd === 'number' ? body.payment.authorized_usd : null;
    out.receipt = body.payment.receipt || null;
  } else {
    out.billedUsd = out.costUsd;
  }
  out.warnings = Array.isArray(body.warnings) ? body.warnings : [];
  return out;
}

module.exports = { McpClient, parseAskResult };
