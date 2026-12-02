const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'migrations');
const dst = path.join(__dirname, '..', 'dist', 'migrations');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(dst, f));
