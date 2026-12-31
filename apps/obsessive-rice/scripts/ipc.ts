#!/usr/bin/env bun
// ipc.ts <target> <function> [args...]: the port's `qs ipc call`.
import { join } from 'node:path';
const path = join(process.env.XDG_RUNTIME_DIR || '/tmp', 'obsessive-rice-port.sock');
let out = '';
await new Promise<void>((resolve, reject) => {
  Bun.connect({
    unix: path,
    socket: {
      open(s) { s.write(JSON.stringify(process.argv.slice(2)) + '\n'); },
      data(_s, d) { out += d.toString(); },
      close() { resolve(); },
      error(_s, e) { reject(e); },
    },
  }).catch(reject);
});
process.stdout.write(out);
