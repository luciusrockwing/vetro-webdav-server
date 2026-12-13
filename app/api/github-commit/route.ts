import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_REPO = 'luciusrockwing/vetro-webdav-server';
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const IGNORE_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  '.aistudio',
  'coverage',
]);

const IGNORE_FILES = new Set(['.DS_Store', 'package-lock.json']);

function ghHeaders(token: string, contentType = 'application/json') {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'vetro-webdav-studio',
    'Content-Type': contentType,
  };
}

async function ghFetch<T>(
  url: string,
  token: string,
  init?: RequestInit
): Promise<{ status: number; data: T | null; message: string }> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...ghHeaders(token),
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  });

  const text = await res.text();
  let parsed: T | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as T;
    } catch {
      parsed = null;
    }
  }
  const msg =
    parsed &&
    typeof parsed === 'object' &&
    'message' in parsed &&
    typeof (parsed as { message?: unknown }).message === 'string'
      ? String((parsed as { message: string }).message)
      : text || res.statusText;

  return { status: res.status, data: parsed, message: msg };
}

function collectFiles(dir: string, baseDir: string): string[] {
  let results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const ent of entries) {
    if (IGNORE_DIRS.has(ent.name) || ent.name.startsWith('.tmp-')) continue;
    const fullPath = path.join(dir, ent.name);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');

    if (ent.isDirectory()) {
      results = results.concat(collectFiles(fullPath, baseDir));
    } else if (ent.isFile()) {
      if (ent.name.startsWith('.env') && ent.name !== '.env.example') continue;
      if (IGNORE_FILES.has(ent.name)) continue;
      if (ent.name.endsWith('.log')) continue;
      results.push(relPath);
    }
  }

  return results.sort();
}

export async function GET() {
  const configured = Boolean(process.env.GITHUB_KEY?.trim());
  return NextResponse.json({
    configured,
    defaultRepo: DEFAULT_REPO,
  });
}

export async function POST(req: NextRequest) {
  const token = process.env.GITHUB_KEY?.trim();
  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'GITHUB_KEY is not available in the server environment. Add GITHUB_KEY in AI Studio Secrets.',
      },
      { status: 400 }
    );
  }

  let body: { repo?: string; branch?: string; message?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // optional body
  }

  const repo = String(body.repo || DEFAULT_REPO).trim();
  if (!REPO_RE.test(repo)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Repository must be in owner/repo format (e.g. luciusrockwing/vetro-webdav-server).',
      },
      { status: 400 }
    );
  }

  const [owner, repoName] = repo.split('/');
  const branch = String(body.branch || 'main').trim();
  const commitMessage =
    String(body.message || '').trim() ||
    'feat: v0.1.3 WebDAV Shard - EADDRINUSE fix, real TV IP display, and restart control';

  const repoBaseUrl = `https://api.github.com/repos/${encodeURIComponent(
    owner
  )}/${encodeURIComponent(repoName)}`;

  try {
    // 1. Verify branch exists and get current commit SHA
    const refRes = await ghFetch<{ object: { sha: string } }>(
      `${repoBaseUrl}/git/ref/heads/${encodeURIComponent(branch)}`,
      token
    );

    if (refRes.status !== 200 || !refRes.data?.object?.sha) {
      return NextResponse.json(
        {
          ok: false,
          error: `Could not retrieve branch ref ${branch}: ${refRes.message}`,
        },
        { status: refRes.status || 400 }
      );
    }

    const parentCommitSha = refRes.data.object.sha;

    // 2. Collect all repository files from workspace
    const workspaceRoot = process.cwd();
    const filePaths = collectFiles(workspaceRoot, workspaceRoot);

    if (filePaths.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'No files found to commit.' },
        { status: 400 }
      );
    }

    // 3. Upload blobs for each file
    const treeEntries: {
      path: string;
      mode: '100644';
      type: 'blob';
      sha: string;
    }[] = [];

    for (const relPath of filePaths) {
      const fullPath = path.join(workspaceRoot, relPath);
      const contentBuffer = fs.readFileSync(fullPath);
      const base64Content = contentBuffer.toString('base64');

      const blobRes = await ghFetch<{ sha: string }>(
        `${repoBaseUrl}/git/blobs`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            content: base64Content,
            encoding: 'base64',
          }),
        }
      );

      if (blobRes.status !== 201 || !blobRes.data?.sha) {
        throw new Error(
          `Failed to create blob for ${relPath}: ${blobRes.message}`
        );
      }

      treeEntries.push({
        path: relPath,
        mode: '100644',
        type: 'blob',
        sha: blobRes.data.sha,
      });
    }

    // 4. Create new tree (without base_tree, ensuring deleted files are removed)
    const treeRes = await ghFetch<{ sha: string }>(
      `${repoBaseUrl}/git/trees`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          tree: treeEntries,
        }),
      }
    );

    if (treeRes.status !== 201 || !treeRes.data?.sha) {
      throw new Error(`Failed to create git tree: ${treeRes.message}`);
    }

    const newTreeSha = treeRes.data.sha;

    // 5. Create commit
    const commitRes = await ghFetch<{ sha: string; html_url: string }>(
      `${repoBaseUrl}/git/commits`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          message: commitMessage,
          tree: newTreeSha,
          parents: [parentCommitSha],
        }),
      }
    );

    if (commitRes.status !== 201 || !commitRes.data?.sha) {
      throw new Error(`Failed to create git commit: ${commitRes.message}`);
    }

    const newCommitSha = commitRes.data.sha;
    const commitUrl = commitRes.data.html_url;

    // 6. Update branch ref
    const updateRefRes = await ghFetch<{ object: { sha: string } }>(
      `${repoBaseUrl}/git/refs/heads/${encodeURIComponent(branch)}`,
      token,
      {
        method: 'PATCH',
        body: JSON.stringify({
          sha: newCommitSha,
          force: false,
        }),
      }
    );

    if (updateRefRes.status !== 200) {
      throw new Error(
        `Failed to update branch ${branch} to ${newCommitSha}: ${updateRefRes.message}`
      );
    }

    return NextResponse.json({
      ok: true,
      repo,
      branch,
      commitSha: newCommitSha,
      commitUrl,
      filesCount: treeEntries.length,
      files: filePaths,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : 'Failed to commit to GitHub.',
      },
      { status: 500 }
    );
  }
}
