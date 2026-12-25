#!/usr/bin/env node
// Bundles src/ui/dashboard.js + @modelcontextprotocol/ext-apps + src/ui/dashboard.css
// into a single self-contained assets/dashboard.html (CSP-safe, zero runtime node_modules).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const jsEntry = path.join(root, 'src', 'ui', 'dashboard.js');
const cssPath = path.join(root, 'src', 'ui', 'dashboard.css');
const outHtml = path.join(root, 'assets', 'dashboard.html');

const built = await esbuild.build({
  entryPoints: [jsEntry],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const jsCode = built.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const cssCode = fs.readFileSync(cssPath, 'utf8');

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>IWDB — I Will Do Better 进化看板</title>
  <style>${cssCode}</style>
</head>
<body>
  <div id="app"></div>
  <script>${jsCode}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built self-contained MCP App UI -> ${outHtml} (${kb} KB)`);
