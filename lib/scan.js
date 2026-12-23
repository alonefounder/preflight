// Turn an input (GitHub URL, zip, folder) into a file map the rule engine can run.
// Everything happens in the browser: the repo comes from the public GitHub REST API,
// zips are unzipped with fflate, folders come from an <input webkitdirectory>.

const TEXT_EXT = /\.(jsx?|tsx?|ts|css|scss|html|json|ya?ml|toml|md|txt|env.*|sql|py|rb|go|php|vue|svelte|lock|cfg|ini)$/i;
const SKIP = /(^|\/)(node_modules|\.git|dist|\.next|build|out|vendor|__MACOSX)\//;
const MAX_FILES = 400;
const MAX_BYTES = 300 * 1024;

export function filesFromZip(buffer) {
  const { unzipSync, strFromU8 } = require('fflate');
  const entries = unzipSync(new Uint8Array(buffer));
  const files = new Map();
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/') || SKIP.test(name) || !TEXT_EXT.test(name) || files.size >= MAX_FILES) continue;
    if (data.length > MAX_BYTES) continue;
    files.set(name.replace(/^\//, ''), { text: strFromU8(data) });
  }
  return files;
}

export function filesFromFileList(fileList) {
  const files = new Map();
  const list = [...fileList].filter((f) => !SKIP.test(f.webkitRelativePath || f.name) && TEXT_EXT.test(f.name)).slice(0, MAX_FILES);
  return Promise.all(list.map((f) => f.text().then((text) => {
    const path = (f.webkitRelativePath || f.name).replace(/^[^/]+\//, '');
    files.set(path, { text });
  }))).then(() => files);
}

// GitHub: fetch the default branch tree, then raw file contents.
export async function fetchRepo(owner, repo, onProgress) {
  const treeRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!treeRes.ok) {
    if (treeRes.status === 403) throw new Error('GitHub rate limit reached (60 anonymous requests per hour). Drop a zip or folder instead.');
    if (treeRes.status === 404) throw new Error('Repo not found. Check the URL, and note private repos cannot be scanned.');
    throw new Error(`GitHub returned ${treeRes.status}`);
  }
  const tree = (await treeRes.json()).tree || [];
  const paths = tree.filter((t) => t.type === 'blob' && TEXT_EXT.test(t.path) && !SKIP.test(t.path) && (t.size || 0) <= MAX_BYTES).slice(0, MAX_FILES);
  const files = new Map();
  let done = 0;
  const BATCH = 8;
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(async (t) => {
      const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${t.path}`);
      if (!r.ok) return [t.path, null];
      const text = await r.text();
      return [t.path, { text }];
    }));
    for (const [p, v] of results) if (v) files.set(p, v);
    done += batch.length;
    if (onProgress) onProgress(done, paths.length);
  }
  if (!files.size) throw new Error('No readable source files found in this repo.');
  return files;
}

export function parseRepoUrl(input) {
  const m = String(input || '').trim().match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!m) return null;
  return { owner: m[1], repo: m[2].replace(/\.git$/, '') };
}
