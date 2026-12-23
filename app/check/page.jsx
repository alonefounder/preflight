'use client';

import { useState, useRef } from 'react';
import { runChecks } from '../../lib/rules';
import { parseRepoUrl, fetchRepo, filesFromZip, filesFromFileList } from '../../lib/scan';
import { toMarkdown, regressionDiff } from '../../lib/report';

const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

export default function Check() {
  const [tab, setTab] = useState('github');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [meta, setMeta] = useState({});
  const [report, setReport] = useState('');
  const [regress, setRegress] = useState(null);
  const zipRef = useRef(null);
  const dirRef = useRef(null);

  async function scan(files, name) {
    setBusy(true); setError(''); setResult(null); setReport(''); setRegress(null);
    setProgress('Running checks…');
    try {
      const r = runChecks(files);
      const md = toMarkdown(r, { name });
      setResult(r); setMeta({ name }); setReport(md);
      let prev = null;
      try { prev = JSON.parse(localStorage.getItem('preflight:' + name) || 'null'); } catch (e) { prev = null; }
      if (prev) setRegress(regressionDiff(r, prev));
      localStorage.setItem('preflight:' + name, JSON.stringify(r));
    } catch (e) {
      setError(e.message || String(e));
    } finally { setBusy(false); setProgress(''); }
  }

  async function scanGithub() {
    const parsed = parseRepoUrl(url);
    if (!parsed) { setError('Paste a GitHub repo URL like github.com/owner/repo'); return; }
    setBusy(true); setError('');
    try {
      const files = await fetchRepo(parsed.owner, parsed.repo, (d, t) => setProgress(`Fetched ${d}/${t} files…`));
      await scan(files, `${parsed.owner}/${parsed.repo}`);
    } catch (e) { setError(e.message || String(e)); setBusy(false); setProgress(''); }
  }

  const sevClass = (v) => v === 'FIX FIRST' ? 'FIX' : v === 'DO NOT SHIP' ? 'DO' : 'SHIP';
  const sorted = result ? [...result.findings].sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9)) : [];

  return (
    <div className="wrap checker">
      <header className="nav">
        <div className="logo"><a href="/" style={{ color: 'inherit' }}>Preflight<span>.</span></a></div>
      </header>
      <div className="panel" style={{ marginTop: 24 }}>
        <div className="tabs">
          <button className={'tab' + (tab === 'github' ? ' on' : '')} onClick={() => setTab('github')}>GitHub URL</button>
          <button className={'tab' + (tab === 'zip' ? ' on' : '')} onClick={() => setTab('zip')}>Zip</button>
          <button className={'tab' + (tab === 'folder' ? ' on' : '')} onClick={() => setTab('folder')}>Folder</button>
        </div>
        {tab === 'github' && (
          <div>
            <input type="text" placeholder="github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && scanGithub()} />
            <div className="actions"><button className="primary" onClick={scanGithub} disabled={busy}>{busy ? 'Checking…' : 'Run preflight'}</button></div>
            <p style={{ color: 'var(--dim)', fontSize: 13 }}>Public repos only. Fetched from the GitHub API right in your browser (60 anonymous requests per hour — a big repo may hit the limit; zip works always). Your code never leaves your machine.</p>
          </div>
        )}
        {tab === 'zip' && (
          <div>
            <input type="file" accept=".zip" ref={zipRef} onChange={async (e) => { const f = e.target.files[0]; if (!f) return; const { unzipSync, strFromU8 } = await import('fflate'); const entries = unzipSync(new Uint8Array(await f.arrayBuffer())); const files = new Map(); for (const [name, data] of Object.entries(entries)) { if (name.endsWith('/') || /(^|\/)(node_modules|\.git|dist|\.next|build|out)\//.test(name) || files.size >= 400 || data.length > 300 * 1024) continue; if (!/\.(jsx?|tsx?|ts|css|scss|html|json|ya?ml|toml|md|txt|env|sql|py|rb|go|php|vue|svelte|cfg|ini)$/i.test(name)) continue; files.set(name.replace(/^\//, ''), { text: strFromU8(data) }); } await scan(files, f.name.replace(/\.zip$/, '')); }} />
            <p style={{ color: 'var(--dim)', fontSize: 13 }}>Unzipped in your browser. Nothing uploads.</p>
          </div>
        )}
        {tab === 'folder' && (
          <div>
            <input type="file" ref={dirRef} webkitdirectory="" directory="" multiple onChange={async (e) => { const fl = [...e.target.files]; const files = new Map(); for (const f of fl.slice(0, 400)) { if (!/\.(jsx?|tsx?|ts|css|scss|html|json|ya?ml|toml|md|txt|env|sql|py|rb|go|php|vue|svelte|cfg|ini)$/i.test(f.name)) continue; const path = (f.webkitRelativePath || f.name).replace(/^[^/]+\//, ''); try { files.set(path, { text: await f.text() }); } catch (err) {} } await scan(files, (fl[0] && fl[0].webkitRelativePath || 'project').split('/')[0]); }} />
            <p style={{ color: 'var(--dim)', fontSize: 13 }}>Read locally, checked locally.</p>
          </div>
        )}
        {progress && <p style={{ color: 'var(--accent)' }}>{progress}</p>}
        {error && <p style={{ color: 'var(--bad)' }}>{error}</p>}
      </div>

      {result && (
        <div style={{ marginTop: 24 }}>
          <div className="panel">
            <div className="score">{meta.name} · {result.fileCount} files · {new Date(result.checkedAt).toLocaleString()}</div>
            <div className={'verdict ' + sevClass(result.verdict)}>{result.verdict}</div>
            <div className="score">Score {result.score}/100 · {result.findings.length} finding(s)</div>
            {regress && regress.introduced.length > 0 && (
              <div className="regress" style={{ marginTop: 16 }}>
                <h4>Regression vs your last scan</h4>
                {regress.introduced.map((f, i) => <p key={i} style={{ margin: '4px 0', fontSize: 14 }}>⚠ {f.title} — {f.file}:{f.line} (was safe before, unsafe now)</p>)}
              </div>
            )}
            {regress && regress.introduced.length === 0 && (
              <div className="regress" style={{ marginTop: 16, borderColor: 'var(--ok)', background: 'rgba(47,191,113,.08)' }}>
                <h4 style={{ color: 'var(--ok)' }}>No regressions vs your last scan</h4>
              </div>
            )}
          </div>
          <div style={{ marginTop: 20 }}>
            {sorted.map((f) => (
              <div key={f.id} className={'finding ' + f.severity}>
                <h4>{f.title}</h4>
                <div className="meta">{f.severity.toUpperCase()} · {f.rule} · {f.file}:{f.line}</div>
                {f.why && <p className="why">{f.why}</p>}
                {f.fix && <p className="fix">Fix: {f.fix}</p>}
              </div>
            ))}
            {!sorted.length && <p style={{ color: 'var(--ok)' }}>No findings. Clean preflight.</p>}
          </div>
          <div className="actions">
            <button className="primary" onClick={() => { const blob = new Blob([report], { type: 'text/markdown' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'preflight-report.md'; a.click(); }}>Download report (Markdown)</button>
            <button className="tab" onClick={() => navigator.clipboard.writeText(report)}>Copy report</button>
            <button className="tab" onClick={() => setReport(report === '' ? toMarkdown(result, meta) : '')}>{report ? 'Hide report' : 'Preview report'}</button>
          </div>
          {report && <textarea className="report" readOnly value={report} />}
          <p style={{ color: 'var(--dim)', fontSize: 13, marginTop: 10 }}>README badge: <code>[![Preflight](https://img.shields.io/badge/preflight-{result.verdict.replace(/ /g, '_')}-{result.verdict === 'SHIP' ? '2fbf71' : result.verdict === 'FIX FIRST' ? 'ffb224' : 'ff4d5e'})]({typeof window !== 'undefined' ? window.location.href : ''})</code></p>
        </div>
      )}
      <footer className="foot" style={{ marginTop: 60 }}>Preflight · rule-based checks run entirely in your browser · built for the JioCoder Hackathon January 2027</footer>
    </div>
  );
}
