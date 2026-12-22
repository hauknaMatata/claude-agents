// Udaje program StudioMCP (stdio) w testach.
const T = ['script_read', 'execute_luau', 'open_place', 'upload_image'].map(name => ({ name, description: name, inputSchema: { type: 'object' } }));
require('readline').createInterface({ input: process.stdin }).on('line', l => {
  const q = JSON.parse(l); if (q.id === undefined) return;
  const r = q.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x', version: '1' } } : q.method === 'tools/list' ? { tools: T } : { content: [{ type: 'text', text: 'STUDIO OK ' + q.params.arguments.code }] };
  console.log(JSON.stringify({ jsonrpc: '2.0', id: q.id, result: r }));
});
