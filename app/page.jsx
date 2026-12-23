import Link from 'next/link';

export default function Home() {
  return (
    <div className="wrap">
      <header className="nav">
        <div className="logo">Preflight<span>.</span></div>
        <Link className="right" href="/check/">Run a check →</Link>
      </header>
      <section className="hero">
        <h1>Catch what your AI coding tool got <em>almost</em> right, before it ships.</h1>
        <p>Preflight checks AI-generated projects for the mistakes AI keeps making: permissive database rules, secrets in client code, forms that validate only in the browser, and fixes that quietly break other things.</p>
        <Link className="cta" href="/check/">Check a project — free, in your browser</Link>
        <div className="badge-row">
          <span className="chip">No account</span>
          <span className="chip">No server</span>
          <span className="chip">Code never leaves your machine</span>
        </div>
      </section>
      <section className="grid">
        <div className="card"><h3>Rule-based checks</h3><p>A fixed set of checks for the mistakes AI scaffolds keep shipping: secrets in client bundles, Supabase tables with row-level security off, POST endpoints that trust the body, admin and debug routes left reachable, XSS sinks, eval() on runtime input, wildcard CORS with credentials, and SQL built by concatenation.</p></div>
        <div className="card"><h3>Verdict, not a wall of lint</h3><p>One plain-language verdict — Ship, Fix first, or Do not ship — with every finding tied to the exact file and line, and a suggested fix you can paste.</p></div>
        <div className="card"><h3>Regression diff</h3><p>Compare against your last scan. Preflight flags anything that was safe before and is unsafe now: the "fix one thing, break another" loop, caught.</p></div>
      </section>
      <section className="howto">
        <h2>Three steps</h2>
        <div className="step"><b>1.</b><p>Paste a GitHub repo URL, or drop a zip or folder. Everything is fetched and checked locally in your browser.</p></div>
        <div className="step"><b>2.</b><p>Read the verdict. Every finding names the file, the line, why it matters, and the fix.</p></div>
        <div className="step"><b>3.</b><p>Export the Markdown report, or grab the Preflight badge for your README and PR.</p></div>
      </section>
      <footer className="foot">Preflight · built for the JioCoder Hackathon January 2027 · runs entirely client-side</footer>
    </div>
  );
}
