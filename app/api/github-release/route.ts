import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_REPO = 'luciusrockwing/vetro-webdav-server';
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TAG_RE = /^[A-Za-z0-9._-]{1,40}$/;
const BUNDLE_RE = /^[a-z0-9][a-z0-9.-]*\.vplugin$/;
const MAX_TEXT_BYTES = 512 * 1024;

interface ReleaseRequestBody {
  repo?: string;
  tag?: string;
  bundleFilename?: string;
  vpluginText?: string;
  repoReadme?: string;
  manifestJson?: string;
  indexJs?: string;
  releaseTitle?: string;
}

interface GitHubAsset {
  id: number;
  name: string;
  size: number;
  browser_download_url: string;
}

interface GitHubRelease {
  id: number;
  html_url: string;
  upload_url: string;
  tag_name: string;
  assets?: GitHubAsset[];
}

function ghHeaders(token: string, contentType = 'application/json') {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'vetro-webdav-studio',
    'Content-Type': contentType,
  };
}

async function ghJson<T>(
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

async function upsertRepoFile(
  owner: string,
  repoName: string,
  branch: string,
  filePath: string,
  content: string,
  commitMessage: string,
  token: string
) {
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(
    owner
  )}/${encodeURIComponent(repoName)}/contents/${filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

  const existing = await ghJson<{ sha?: string }>(
    `${apiUrl}?ref=${encodeURIComponent(branch)}`,
    token
  );
  const sha = existing.status === 200 ? existing.data?.sha : undefined;

  const putRes = await ghJson<{ content?: { html_url?: string } }>(
    apiUrl,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        message: commitMessage,
        content: Buffer.from(content, 'utf8').toString('base64'),
        branch,
        ...(sha ? { sha } : {}),
      }),
    }
  );

  if (putRes.status < 200 || putRes.status >= 300) {
    throw new Error(`Failed to commit ${filePath}: ${putRes.message}`);
  }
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
        missingSecret: true,
        error:
          'GITHUB_KEY is not available in the server environment. Add GITHUB_KEY in AI Studio Secrets and restart the server.',
      },
      { status: 400 }
    );
  }

  let body: ReleaseRequestBody;
  try {
    body = (await req.json()) as ReleaseRequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const repo = String(body.repo || DEFAULT_REPO).trim();
  if (!REPO_RE.test(repo)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Repository must be in owner/repo format (e.g. luciusrockwing/vetro-webdav-server).',
      },
      { status: 400 }
    );
  }

  const tag = String(body.tag || 'v0.1.3').trim();
  if (!TAG_RE.test(tag)) {
    return NextResponse.json(
      { ok: false, error: 'Release tag may only contain letters, digits, dots, underscores, and hyphens.' },
      { status: 400 }
    );
  }

  const bundleFilename = String(
    body.bundleFilename || 'webdav-server-0.1.3.vplugin'
  ).trim();
  if (!BUNDLE_RE.test(bundleFilename)) {
    return NextResponse.json(
      { ok: false, error: 'Bundle filename must end with .vplugin.' },
      { status: 400 }
    );
  }

  const rawVpluginText =
    typeof body.vpluginText === 'string' ? body.vpluginText : '';
  const vpluginText = rawVpluginText
    ? rawVpluginText.endsWith('\n')
      ? rawVpluginText
      : `${rawVpluginText}\n`
    : '';
  const repoReadme = typeof body.repoReadme === 'string' ? body.repoReadme : '';
  const manifestJson =
    typeof body.manifestJson === 'string' ? body.manifestJson : '';
  const indexJs = typeof body.indexJs === 'string' ? body.indexJs : '';

  if (!vpluginText || !repoReadme || !manifestJson || !indexJs) {
    return NextResponse.json(
      { ok: false, error: 'Missing required plugin or README payload.' },
      { status: 400 }
    );
  }

  if (
    Buffer.byteLength(vpluginText, 'utf8') > MAX_TEXT_BYTES ||
    Buffer.byteLength(repoReadme, 'utf8') > MAX_TEXT_BYTES ||
    Buffer.byteLength(indexJs, 'utf8') > MAX_TEXT_BYTES
  ) {
    return NextResponse.json(
      { ok: false, error: 'Payload exceeds 512 KiB per-file limit.' },
      { status: 413 }
    );
  }

  const [owner, repoName] = repo.split('/');
  const repoBaseUrl = `https://api.github.com/repos/${encodeURIComponent(
    owner
  )}/${encodeURIComponent(repoName)}`;

  try {
    // 1. Check repository existence, or create if 404
    let defaultBranch = 'main';
    const repoCheck = await ghJson<{ default_branch?: string }>(
      repoBaseUrl,
      token
    );

    if (repoCheck.status === 404) {
      const me = await ghJson<{ login?: string }>(
        'https://api.github.com/user',
        token
      );
      if (me.status !== 200 || !me.data?.login) {
        return NextResponse.json(
          {
            ok: false,
            error: `GitHub authentication check failed: ${me.message}`,
          },
          { status: 401 }
        );
      }

      const createUrl =
        me.data.login.toLowerCase() === owner.toLowerCase()
          ? 'https://api.github.com/user/repos'
          : `https://api.github.com/orgs/${encodeURIComponent(owner)}/repos`;

      const created = await ghJson<{ default_branch?: string }>(
        createUrl,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            name: repoName,
            description:
              'Low-RAM USB WebDAV server plugin (Vetro Shard) for Samsung SmartTVs running Vetro.',
            private: false,
            auto_init: true,
          }),
        }
      );

      if (created.status < 200 || created.status >= 300) {
        return NextResponse.json(
          {
            ok: false,
            error: `Repository ${repo} was not found and could not be created: ${created.message}`,
          },
          { status: 400 }
        );
      }
      defaultBranch = created.data?.default_branch || 'main';
    } else if (repoCheck.status >= 200 && repoCheck.status < 300) {
      defaultBranch = repoCheck.data?.default_branch || 'main';
    } else {
      return NextResponse.json(
        {
          ok: false,
          error: `Could not access ${repo}: ${repoCheck.message}`,
        },
        { status: repoCheck.status >= 400 ? repoCheck.status : 500 }
      );
    }

    // 2. Commit README.md, manifest.json, and index.js
    await upsertRepoFile(
      owner,
      repoName,
      defaultBranch,
      'README.md',
      repoReadme,
      `docs: update README.md for ${tag}`,
      token
    );
    await upsertRepoFile(
      owner,
      repoName,
      defaultBranch,
      'manifest.json',
      manifestJson,
      `chore: update manifest.json for ${tag}`,
      token
    );
    await upsertRepoFile(
      owner,
      repoName,
      defaultBranch,
      'index.js',
      indexJs,
      `feat: update WebDAV Shard index.js for ${tag}`,
      token
    );

    // 3. Create or update GitHub Release
    const sha256 = crypto
      .createHash('sha256')
      .update(vpluginText, 'utf8')
      .digest('hex');
    const shaText = `${sha256}  ${bundleFilename}\n`;

    const releaseTitle =
      String(body.releaseTitle || '').trim() ||
      `USB WebDAV Server ${tag}`;
    const releaseBody = [
      `Low-RAM USB WebDAV server Vetro Shard for Samsung SmartTVs (tested on QA43Q65BAKXXT / Tizen 6.5).`,
      '',
      `### One-Click Install`,
      `1. Download \`${bundleFilename}\` below.`,
      `2. Open Vetro Dashboard -> **Vetro Shards** -> enable **Developer mode**.`,
      `3. Click **Add a plugin** -> **or from a file** and select \`${bundleFilename}\`.`,
      '',
      `### SHA-256`,
      `\`\`\``,
      shaText.trim(),
      `\`\`\``,
    ].join('\n');

    let release: GitHubRelease | null = null;
    const existingRel = await ghJson<GitHubRelease>(
      `${repoBaseUrl}/releases/tags/${encodeURIComponent(tag)}`,
      token
    );

    if (existingRel.status === 200 && existingRel.data) {
      const patched = await ghJson<GitHubRelease>(
        `${repoBaseUrl}/releases/${existingRel.data.id}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: releaseTitle,
            body: releaseBody,
          }),
        }
      );
      release = patched.data || existingRel.data;
    } else {
      const createdRel = await ghJson<GitHubRelease>(
        `${repoBaseUrl}/releases`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            tag_name: tag,
            target_commitish: defaultBranch,
            name: releaseTitle,
            body: releaseBody,
            draft: false,
            prerelease: false,
          }),
        }
      );
      if (
        createdRel.status < 200 ||
        createdRel.status >= 300 ||
        !createdRel.data
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Files committed, but release ${tag} creation failed: ${createdRel.message}`,
          },
          { status: 500 }
        );
      }
      release = createdRel.data;
    }

    // 4. Replace matching assets and upload .vplugin + .sha256
    const existingAssets = release.assets || [];
    const shaFilename = `${bundleFilename}.sha256`;
    for (const asset of existingAssets) {
      if (asset.name === bundleFilename || asset.name === shaFilename) {
        await ghJson(
          `${repoBaseUrl}/releases/assets/${asset.id}`,
          token,
          { method: 'DELETE' }
        );
      }
    }

    const baseUploadStr = String(release.upload_url || '').replace(
      /\{[^}]*\}/g,
      ''
    );
    const parsedUpload = new URL(baseUploadStr);
    if (
      parsedUpload.protocol !== 'https:' ||
      parsedUpload.hostname !== 'uploads.github.com'
    ) {
      throw new Error('Unexpected GitHub release upload URL');
    }

    const uploadsToPerform = [
      {
        name: bundleFilename,
        contentType: 'application/json',
        content: vpluginText,
      },
      {
        name: shaFilename,
        contentType: 'text/plain; charset=utf-8',
        content: shaText,
      },
    ];

    const uploadedAssets: {
      name: string;
      downloadUrl: string;
      size: number;
    }[] = [];

    for (const item of uploadsToPerform) {
      const u = new URL(parsedUpload.toString());
      u.searchParams.set('name', item.name);

      const upRes = await fetch(u.toString(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'vetro-webdav-studio',
          'Content-Type': item.contentType,
        },
        body: item.content,
        cache: 'no-store',
      });

      const upJson = (await upRes.json()) as GitHubAsset & { message?: string };
      if (!upRes.ok) {
        throw new Error(
          `Asset upload failed for ${item.name}: ${
            upJson.message || upRes.statusText
          }`
        );
      }
      uploadedAssets.push({
        name: upJson.name,
        downloadUrl: upJson.browser_download_url,
        size: upJson.size,
      });
    }

    return NextResponse.json({
      ok: true,
      repo,
      tag,
      releaseUrl: release.html_url,
      assets: uploadedAssets,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'GitHub release failed.',
      },
      { status: 500 }
    );
  }
}
