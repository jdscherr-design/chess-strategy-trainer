// Publishes this folder to GitHub Pages using only the GitHub CLI (no git needed).
//   node deploy.mjs "What changed"
// First run creates the public repository and turns Pages on.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'chess-strategy-trainer', BRANCH = 'main';
const SKIP = new Set(['.git', '.DS_Store', 'node_modules', '.claude']);
const root = dirname(fileURLToPath(import.meta.url));
const message = `${process.argv[2] ?? 'Update site'}${process.env.COMMIT_TRAILER ? `\n\n${process.env.COMMIT_TRAILER}` : ''}`;

const gh = (args, body) => execFileSync('gh', args, { input: body && JSON.stringify(body), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const api = (method, path, body) => { const out = gh(['api', '-X', method, path, ...(body ? ['--input', '-'] : [])], body); return out ? JSON.parse(out) : null; };
const find = (path) => { try { return api('GET', path); } catch (e) { if (/HTTP 40[49]/.test(e.stderr)) return null; throw e; } };

const user = api('GET', 'user'), repo = `repos/${user.login}/${REPO}`;
// GitHub's private address, so your real email never appears in public commits.
const author = { name: user.login, email: `${user.id}+${user.login}@users.noreply.github.com` };

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full); else files.push(full);
  }
})(root);

if (!find(repo)) {
  gh(['repo', 'create', REPO, '--public', '--description', 'Play chess against the computer and learn one of five strategies, with every move explained.']);
  console.log(`Created ${user.login}/${REPO}`);
}
if (!find(`${repo}/git/ref/heads/${BRANCH}`)) {
  // An empty repository needs one file before it accepts full commits.
  api('PUT', `${repo}/contents/README.md`, { message: 'Start repository', branch: BRANCH, content: readFileSync(join(root, 'README.md')).toString('base64'), author, committer: author });
}

const parent = api('GET', `${repo}/git/ref/heads/${BRANCH}`).object.sha;
const tree = files.map((f) => ({
  path: relative(root, f).split(sep).join('/'), mode: '100644', type: 'blob',
  sha: api('POST', `${repo}/git/blobs`, { content: readFileSync(f).toString('base64'), encoding: 'base64' }).sha,
}));
const treeSha = api('POST', `${repo}/git/trees`, { tree }).sha;
if (treeSha === api('GET', `${repo}/git/commits/${parent}`).tree.sha) console.log('Nothing changed since the last deploy.');
else {
  const commit = api('POST', `${repo}/git/commits`, { message, tree: treeSha, parents: [parent], author, committer: author });
  api('PATCH', `${repo}/git/refs/heads/${BRANCH}`, { sha: commit.sha });
  console.log(`Pushed ${files.length} files as ${commit.sha.slice(0, 7)}`);
}
const pages = find(`${repo}/pages`) ?? api('POST', `${repo}/pages`, { source: { branch: BRANCH, path: '/' } });
console.log(`Live in a minute or so: ${pages.html_url}`);
