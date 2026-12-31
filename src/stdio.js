#!/usr/bin/env node
import { directory, settings, endpoint, connect } from './config.js';
import { parseArgs } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import pkg from '../package.json' with { type: 'json' };
import { service } from './core.js';
import { packs } from './packs.js';

async function start() {
  const { values } = parseArgs({ options: { 'enable-controls': { type: 'boolean' }, host: { type: 'string' }, port: { type: 'string' } } });
  const dir = directory();
  const address = endpoint({ ...settings(dir), ...values });
  const open = () => connect(address);
  const history = async input => (await import('./history.js')).history(dir, input);
  const { tools, valid, call } = service({ open, history, packs, enabled: values['enable-controls'] });
  const server = new Server({ name: pkg.name, version: pkg.version }, { capabilities: { tools: {} } });
  const shutdown = new AbortController();
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const input = params.arguments ?? {};
    if (!valid(params.name, input)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid tool or arguments');
    }
    const result = await call(params.name, input, AbortSignal.any([signal, shutdown.signal]));
    return {
      isError: !['catalog', 'observed', 'no_samples', 'readback_matches', 'already_reported'].includes(result.state),
      structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }]
    };
  });

  // EOF can arrive while a snapshot is still waiting for its first event.
  const stop = () => {
    shutdown.abort();
    void server.close();
  };
  process.stdin.once('end', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await server.connect(new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 1024 * 1024 }));
}

start().catch(() => {
  console.error('Cannot start fsuipc-mcp. Check --host and --port.');
  process.exitCode = 1;
});
