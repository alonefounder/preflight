// Preflight rule engine — rule-based checks for AI-typical mistakes.
// Every rule runs over a project file map { path -> { text, lines } } and
// returns findings: { id, rule, severity, file, line, title, why, fix }.
// Severity: 'critical' | 'high' | 'medium' | 'low'.

const CLIENT_HINTS = /\.(jsx?|tsx?|vue|svelte)$/;
const ENV_FILE = /\.env|\.env\./;
const SQL_FILE = /\.(sql)$/;
const CONFIG_FILE = /\.(json|ya?ml|toml|ini|conf)$/;

const SECRET_PATTERNS = [
  { re: /(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/, name: 'Stripe key', fix: 'Move it to an environment variable the server reads. Never ship live keys in client bundles.' },
  { re: /AKIA[0-9A-Z]{12,20}/, name: 'AWS access key id', fix: 'Revoke it, rotate to an IAM role or a server-only env var, and purge it from git history.' },
  { re: /gh[pousr]_[A-Za-z0-9]{30,}/, name: 'GitHub token', fix: 'Revoke it at github.com/settings/tokens and load it from a server-side env var.' },
  { re: /AIza[0-9A-Za-z_-]{30,}/, name: 'Google API key', fix: 'Restrict it by referrer or move it server-side; rotate it if it was committed.' },
  { re: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.?[A-Za-z0-9_-]*/, name: 'Hardcoded JWT', fix: 'JWTs are credentials. Load them from env at request time, never commit them.' },
  { re: /sbp_[A-Za-z0-9]{30,}|supabase.*service[_-]?role/i, name: 'Supabase service-role key', fix: 'The service-role key bypasses row-level security. Server only, never NEXT_PUBLIC_, never in client code.' },
  { re: /(?:password|passwd|pwd|secret|api[_-]?key|token|auth)\s*[:=]\s*["'][^"']{8,}["']/i, name: 'Hardcoded credential', fix: 'Replace the literal with an environment variable and rotate the exposed value.' },
];

function ruleSecretsInClient(files, add) {
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path)) continue;
    const text = f.text || '';
    SECRET_PATTERNS.forEach((p, i) => {
      const m = text.match(p.re);
      if (!m) return;
      const line = text.slice(0, m.index).split('\n').length;
      // NEXT_PUBLIC_ vars are public by design; only flag when a secret-shaped literal is inlined
      add({
        id: `secret-${i}-${path}-${line}`,
        rule: 'Secrets in client code',
        severity: /service[_-]?role|AKIA|sk_live/.test(p.name.toLowerCase() + m[0]) ? 'critical' : 'high',
        file: path, line,
        title: `${p.name} appears in client code`,
        why: 'Anything in a client bundle ships to every visitor. A committed key is a live credential, not a config value.',
        fix: p.fix,
      });
    });
  }
}

function ruleEnvCommitted(files, add) {
  for (const [path, f] of files) {
    if (!ENV_FILE.test(path)) continue;
    const text = f.text || '';
    const interesting = text.split('\n').map((l, i) => ({ l, i }))
      .filter(({ l }) => /=/.test(l) && !/^\s*#/.test(l) && !/example|sample|placeholder|your[_-]?key|xxx|changeme/i.test(l) && /KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE/i.test(l));
    if (!interesting.length) continue;
    add({
      id: `envfile-${path}`,
      rule: 'Secrets in client code',
      severity: 'high',
      file: path, line: interesting[0].i + 1,
      title: '.env file with real-looking values is in the project',
      why: 'Committed env files leak into builds, bundles and git history even when the app never imports them.',
      fix: 'git rm --cached the file, add it to .gitignore, rotate every value it held, and ship a .env.example with empty values.',
    });
  }
}

function ruleRls(files, add) {
  const sqlFiles = [...files.keys()].filter((p) => SQL_FILE.test(p) || /supabase/i.test(p));
  let sqlHasRls = false, sqlText = '';
  for (const p of sqlFiles) { sqlText += '\n' + ((files.get(p) && files.get(p).text) || ''); }
  if (sqlText) sqlHasRls = /enable\s+row\s+level\s+security|create\s+policy/i.test(sqlText);

  let clientUsesSupabase = false, firstUse = null;
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path) || !/supabase/i.test(f.text || '')) continue;
    clientUsesSupabase = true;
    if (!firstUse) {
      const m = (f.text || '').match(/createClient|supabase-js/i);
      if (m) firstUse = { file: path, line: (f.text || '').slice(0, m.index).split('\n').length };
    }
    if (/service[_-]?role/i.test(f.text || '')) {
      add({
        id: `rls-svc-${path}`,
        rule: 'Database row-level security left off',
        severity: 'critical', file: path, line: firstUse ? firstUse.line : 1,
        title: 'Supabase client created with the service-role key',
        why: 'The service-role key ignores row-level security entirely. In a browser bundle it means every visitor is a database admin.',
        fix: 'Use the public anon key in the client and enforce access with RLS policies. Keep service-role on a server.',
      });
    }
  }
  if (clientUsesSupabase && sqlFiles.length && !sqlHasRls && firstUse) {
    add({
      id: 'rls-off',
      rule: 'Database row-level security left off',
      severity: 'critical', file: firstUse.file, line: firstUse.line,
      title: 'Supabase tables with no row-level security policies found',
      why: 'The AI generated the client and the schema but never enabled RLS, so anon-key users can read and write every row.',
      fix: 'For each table: ALTER TABLE x ENABLE ROW LEVEL SECURITY; then add policies for select/insert/update/delete scoped to auth.uid().',
    });
  }
}

function ruleServerValidation(files, add) {
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path) || !f.text) continue;
    const text = f.text;
    if (!/app\.post\(|router\.post\(|\.post\(\s*['"`]\/api|express\(\)/i.test(text)) continue;
    const hasValidation = /zod|yup|joi|ajv|superstruct|express-validator|validate/i.test(text);
    if (!hasValidation) {
      const m = text.match(/app\.post\(|router\.post\(|\.post\(\s*['"`]\/api/i);
      add({
        id: `validation-${path}`,
        rule: 'Forms validated in the browser only',
        severity: 'high', file: path, line: text.slice(0, m.index).split('\n').length,
        title: 'POST endpoint trusts the request body',
        why: 'Client-side validation is a UX layer, not security. Anyone can POST arbitrary JSON straight to this route.',
        fix: 'Validate the body server-side (zod, joi or manual checks) before it touches the database, and return 400 on failure.',
      });
    }
  }
}

function ruleDebugAdmin(files, add) {
  for (const [path] of files) {
    const m = path.match(/(?:^|\/)(admin|debug|test|internal)(?:\/|$)/i);
    if (!m) continue;
    const f = files.get(path);
    const hasAuth = /auth|session|middleware|requireUser|isAuthenticated|verify/i.test(f.text || '');
    if (hasAuth) continue;
    add({
      id: `debug-${path}`,
      rule: 'Leftover debug or admin routes',
      severity: 'high', file: path, line: 1,
      title: `"${m[1]}" route ships with no auth check`,
      why: 'AI scaffolds often leave admin or debug pages reachable. Anyone who guesses the URL owns them.',
      fix: 'Delete the route, or guard it with middleware that checks the session before anything renders.',
    });
  }
}

function ruleConsoleNoise(files, add) {
  let worst = null;
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path) || !f.text) continue;
    const n = (f.text.match(/console\.log\(/g) || []).length;
    if (n >= 15 && (!worst || n > worst.n)) worst = { path, n, line: (f.text.match(/console\.log\(/) || { index: 0 }).index };
  }
  if (worst) {
    add({
      id: `console-${worst.path}`,
      rule: 'Leftover debug or admin routes',
      severity: 'low', file: worst.path,
      line: (worst.line !== undefined) ? worst.path.length : 1,
      title: `${worst.n} console.log calls left in ${worst.path}`,
      why: 'Debug logging from the build session leaks internals to users and reads as unfinished.',
      fix: 'Strip or route through a logger that is silent in production.',
    });
  }
}

function ruleMissingReadme(files, add) {
  const hasReadme = [...files.keys()].some((p) => /^readme\.md$/i.test(p));
  if (hasReadme) return;
  add({
    id: 'readme-missing',
    rule: 'Leftover debug or admin routes',
    severity: 'low', file: 'README.md', line: 1,
    title: 'No README in the repo',
    why: 'A repo without a README is unreadable to the next developer, and judges cannot tell what it does.',
    fix: 'Add a README with the one-line pitch, the problem, setup steps and the demo link.',
  });
}


function ruleXss(files, add) {
  const PATTERNS = [
    { re: /dangerouslySetInnerHTML/, name: 'dangerouslySetInnerHTML', fix: 'Render user data as text nodes or sanitize with DOMPurify before it reaches the DOM.' },
    { re: /\.innerHTML\s*=/, name: 'innerHTML assignment', fix: 'Build DOM with textContent or createElement, or sanitize the HTML before injecting it.' },
    { re: /document\.write\s*\(/, name: 'document.write', fix: 'Replace document.write with proper DOM APIs; it bypasses every sanitisation layer.' },
  ];
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path)) continue;
    const lines = (f.text || '').split('\n');
    lines.forEach((l, i) => {
      for (const p of PATTERNS) {
        if (!p.re.test(l)) continue;
        if (/dompurify|sanitize/i.test(l)) continue;
        add({
          id: `xss-${p.name}-${path}-${i + 1}`,
          rule: 'XSS-prone rendering',
          severity: 'high',
          file: path, line: i + 1,
          title: `${p.name} on a client file`,
          why: 'Raw HTML injection points are the classic XSS sink, and AI-generated code reaches for them whenever it renders rich text.',
          fix: p.fix,
        });
      }
    });
  }
}

function ruleEval(files, add) {
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path)) continue;
    const lines = (f.text || '').split('\n');
    lines.forEach((l, i) => {
      if (/\beval\s*\(/.test(l) || /new\s+Function\s*\(/.test(l)) {
        if (/eslint|jshint|lint/.test(l)) return;
        add({
          id: `eval-${path}-${i + 1}`,
          rule: 'Dynamic code execution',
          severity: 'high',
          file: path, line: i + 1,
          title: 'eval() or new Function() executes code at runtime',
          why: 'Any string reaching eval becomes code. In AI-generated apps the string is usually user-influenced input.',
          fix: 'Replace eval/new Function with explicit logic, a parser, or a lookup table.',
        });
      }
    });
  }
}

function ruleCors(files, add) {
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path) && !CONFIG_FILE.test(path)) continue;
    const lines = (f.text || '').split('\n');
    lines.forEach((l, i) => {
      if (!/Access-Control-Allow-Origin|cors\s*\(|origin\s*:\s*["']\*/i.test(l)) return;
      const window = lines.slice(Math.max(0, i - 3), i + 4).join('\n');
      if (!/credentials\s*:\s*true|withCredentials\s*[:=]\s*true/i.test(window)) return;
      add({
        id: `cors-${path}-${i + 1}`,
        rule: 'Wide-open CORS',
        severity: 'high',
        file: path, line: i + 1,
        title: 'Wildcard CORS combined with credentials',
        why: 'Access-Control-Allow-Origin: * together with credentials:true lets any site make credentialed requests as the user.',
        fix: 'Echo a fixed origin allow-list from config instead of the wildcard, and keep credentials scoped to it.',
      });
    });
  }
}

function ruleSqlConcat(files, add) {
  const SQLISH = /SELECT\s|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i;
  for (const [path, f] of files) {
    if (!CLIENT_HINTS.test(path) && !SQL_FILE.test(path)) continue;
    const lines = (f.text || '').split('\n');
    lines.forEach((l, i) => {
      if (!SQLISH.test(l)) return;
      const concatenated = /\+[A-Za-z_$][A-Za-z0-9_$./]*|\$\{[^}]+\}|['"]\s*\+/.test(l);
      const parameterised = /\?|\$\d|named|prepare|parameter/i.test(l);
      if (!concatenated || parameterised) return;
      add({
        id: `sql-${path}-${i + 1}`,
        rule: 'SQL built by string concatenation',
        severity: 'critical',
        file: path, line: i + 1,
        title: 'SQL query built by concatenating values into the string',
        why: 'Concatenated queries are SQL injection by construction; parameterised queries are the fix.',
        fix: 'Switch to parameterised queries or an ORM binding; never interpolate values into SQL text.',
      });
    });
  }
}

const RULES = [
  { name: 'Secrets in client code', run: ruleSecretsInClient },
  { name: 'Database row-level security left off', run: ruleRls },
  { name: 'Forms validated in the browser only', run: ruleServerValidation },
  { name: 'Leftover debug or admin routes', run: ruleDebugAdmin },
  { name: 'Leftover debug or admin routes (env)', run: ruleEnvCommitted },
  { name: 'Leftover debug or admin routes (noise)', run: ruleConsoleNoise },
  { name: 'Leftover debug or admin routes (readme)', run: ruleMissingReadme },
  { name: 'XSS-prone rendering', run: ruleXss },
  { name: 'Dynamic code execution', run: ruleEval },
  { name: 'Wide-open CORS', run: ruleCors },
  { name: 'SQL built by string concatenation', run: ruleSqlConcat },
];

const SEVERITY_WEIGHT = { critical: 40, high: 18, medium: 8, low: 2 };

export function runChecks(files) {
  const findings = [];
  const add = (f) => findings.push(f);
  for (const r of RULES) {
    try { r.run(files, add); } catch (e) { findings.push({ id: `err-${r.name}`, rule: r.name, severity: 'low', file: '(engine)', line: 0, title: `Rule error: ${e.message}`, why: '', fix: '' }); }
  }
  const score = Math.max(0, 100 - findings.reduce((s, f) => s + (SEVERITY_WEIGHT[f.severity] || 0), 0));
  const verdict = findings.some((f) => f.severity === 'critical') ? 'DO NOT SHIP'
    : findings.some((f) => f.severity === 'high') ? 'FIX FIRST'
    : 'SHIP';
  return { findings, score, verdict, checkedAt: new Date().toISOString(), fileCount: files.size };
}

export { SEVERITY_WEIGHT };
