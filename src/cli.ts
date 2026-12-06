#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { errorDetails, ForumError } from './errors.js';
import { createServer, VERSION } from './server.js';

async function main() {
  const command = process.argv[2] ?? 'serve';
  if (['--help', '-h', 'help'].includes(command)) { console.log('elhacker-mcp ' + VERSION + '\n\nCommands:\n  serve     Start the read-only stdio MCP server (default)\n  doctor    Validate local configuration without network\n  check     Verify real public forum access\n  --version Print the version\n\nNode.js >=22. No account or API key. See README.md.'); return; }
  if (['--version', '-v'].includes(command)) { console.log(VERSION); return; }
  if (!['serve', 'doctor', 'check'].includes(command)) throw new ForumError('INVALID_ARGUMENT', 'Unknown command. Use --help.');
  const config = loadConfig();
  if (command === 'doctor') { console.log(JSON.stringify({ ok: true, version: VERSION, node: process.version, config, mode: 'anonymous_public_read_only', dotenvAutoload: false, persistentContentStorage: false }, null, 2)); return; }
  const { server, forum } = createServer(config);
  if (command === 'check') { try { console.log(JSON.stringify({ ok: true, data: await forum.status(true) }, null, 2)); } finally { await server.close(); } return; }
  const transport = new StdioServerTransport();
  await server.connect(transport);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void server.close().finally(() => { process.exitCode = 0; }); });
}
main().catch(error => { process.stderr.write(JSON.stringify({ ok: false, error: errorDetails(error) }) + '\n'); process.exitCode = 1; });
