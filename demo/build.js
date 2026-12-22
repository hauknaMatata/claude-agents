// Składa wersję pokazową z prawdziwej strony. Uruchamia to Vercel.
const fs = require('node:fs'), path = require('node:path');
const out = path.join(__dirname, 'dist'); fs.mkdirSync(out, { recursive: true });
const bar = '<div style="background:#5fe09a;color:#06301a;font-weight:500;padding:7px 14px;font-size:14px;text-align:center">Wersja pokazowa: AI są udawane, nic się nie zapisuje. <a style="color:inherit" href="https://github.com/hauknaMatata/claude-agents">Pełna wersja</a></div>';
let h = fs.readFileSync(path.join(__dirname, '../strona/public/index.html'), 'utf8');
const rep = (a, b) => { if (h.split(a).length !== 2) throw Error('Nie znaleziono: ' + a); h = h.replace(a, () => b); };
rep('<body>', '<body style="display:flex;flex-direction:column">' + bar);
rep('</head>', '<style>#app{flex:1;min-height:0}#out{display:none}</style><meta name="robots" content="noindex"></head>');
rep('<script>', '<script src="demo.js"></script>\n<script>');
fs.writeFileSync(path.join(out, 'index.html'), h); fs.copyFileSync(path.join(__dirname, 'demo.js'), path.join(out, 'demo.js'));
fs.cpSync(path.join(__dirname, '../strona/public/fonts'), path.join(out, 'fonts'), { recursive: true });
