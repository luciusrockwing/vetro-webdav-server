import { DEFAULT_PLUGIN_CONFIG, WebDavPluginConfig } from './webdav-types';

export function generateRepoReadme(
  cfg: WebDavPluginConfig = DEFAULT_PLUGIN_CONFIG,
  repoSlug = 'luciusrockwing/vetro-webdav-server'
): string {
  const id = cfg.id.trim() || 'webdav-server';
  const version = cfg.version.trim() || '0.1.4';
  const name = cfg.name.trim() || 'USB WebDAV Server';
  const uiLabel = cfg.uiLabel.trim() || 'WebDAV';
  const port = cfg.port || 8085;
  const user = cfg.user || 'tv';
  const hwm = cfg.streamHwmKb || 32;
  const maxClients = cfg.maxClients || 4;
  const lockTtl = cfg.lockTtlSec || 300;
  const bundleFile = `${id}-${version}.vplugin`;
  const cleanRepo = repoSlug.trim() || 'luciusrockwing/vetro-webdav-server';
  const releaseLatestBase = `https://github.com/${cleanRepo}/releases/latest/download`;
  const releaseTagUrl = `https://github.com/${cleanRepo}/releases/tag/v${version}`;

  return `# ${name}

A minimal, low-memory WebDAV server plugin (**Vetro Shard**) for Samsung Smart TVs running [Vetro](https://github.com/andrearicci93/vetro) on Tizen. Built with pure Node.js core modules (\`http\`, \`fs\`, \`path\`, \`os\`, \`crypto\`, \`url\`, \`string_decoder\`) in strict ES5 for Node 4.4+ compatibility—with zero npm dependencies, zero external binaries, and zero elevated permissions.

Tested for **Samsung SmartTV QA43Q65BAKXXT (Tizen 6.5)** with external USB HDD storage, sharing the low-RAM streaming and path-safety architecture of [luciusrockwing/vetro-ftp-server](https://github.com/luciusrockwing/vetro-ftp-server).

## One-Click Download

Download the pre-packaged \`.vplugin\` bundle directly from GitHub Releases and upload it into Vetro:

- **[Download ${bundleFile} (Latest Release)](${releaseLatestBase}/${bundleFile})**
- **[Download ${bundleFile}.sha256](${releaseLatestBase}/${bundleFile}.sha256)**
- **[View Release v${version}](${releaseTagUrl})**

> [!NOTE]
> Verify the downloaded package against \`${bundleFile}.sha256\` before installing if transferring over untrusted networks.

## Key Capabilities

- **Predictable Low-RAM Streaming**: File downloads (\`GET\` / \`Range\`) and uploads (\`PUT\`) stream through \`${hwm} KiB\` \`highWaterMark\` pipes, and \`PROPFIND\` directory listings write XML responses sequentially under \`drain\` backpressure (capped at \`4,000\` entries).
- **USB HDD Auto-Detection**: Inspects \`/proc/mounts\` first for real block devices (\`/dev/sd*\`) and TV mount prefixes, then scans \`/dtv/usb\`, \`/opt/media/USBDrive*\`, \`/media\`, and \`/mnt\` with a 2-second scan cache and manual override support.
- **Native OS Client Compatibility**: Implements \`OPTIONS\` (\`DAV: 1, 2\`, \`MS-Author-Via: DAV\`), \`PROPFIND\` (\`Depth: 0\` / \`1\`), \`PROPPATCH\`, \`MKCOL\`, \`PUT\`, \`DELETE\`, \`COPY\`, \`MOVE\`, HTTP \`Range\` (\`206 Partial Content\`) seeking for VLC/Kodi, and capped in-memory \`LOCK\` / \`UNLOCK\` for macOS Finder and Windows Explorer.
- **Security & Path Containment**: HTTP Basic Auth backed by salted PBKDF2-SHA256 password hashes once saved in Vetro settings, per-IP brute-force throttling, and \`fs.realpath\` parent/leaf symlink containment (blocking traversal and dangling symlink writes).

## Installation on Samsung TV (Vetro)

1. Download **[\`${bundleFile}\`](${releaseLatestBase}/${bundleFile})** from the latest release.
2. Open the Vetro dashboard in your browser and go to **Vetro Shards**.
3. Enable **Developer mode** (required for installing local/unsigned \`.vplugin\` packages).
4. Select **Add a plugin** -> **or from a file** and choose \`${bundleFile}\`.
5. Switch **${name}** **ON** in Vetro Shards (required before opening its tab or connecting), then click the **${uiLabel}** tab in Vetro to view the TV's detected LAN URL (\`http://TV_IP:${port}/\`), check USB mounts, restart the server cleanly with **Restart WebDAV**, or update your password.

> [!NOTE]
> Vetro opens the plugin control panel inside its **${uiLabel}** tab via a session URL (\`/plugins/${id}/s/<token>/api/ui\`). Do not browse directly to \`/plugins/${id}/ui\` on Vetro's port; connect WebDAV clients directly to the TV IP and port shown in the **${uiLabel}** tab (if \`${port}\` is busy on the TV, the server retries and automatically falls back to the next free port).

> [!WARNING]
> Default initial credentials are \`${user}\` / \`${cfg.password || 'tv'}\` over plain HTTP on port \`${port}\`. Change the password in the **${uiLabel}** tab before using the share on a shared network, and toggle **Read-only** when only streaming media.

## Configuration & Memory Profile

All options are configurable live from Vetro's **${uiLabel}** tab without editing code:

| Setting | Default | Description |
| :--- | :--- | :--- |
| \`user\` / \`password\` | \`${user}\` / \`••••\` | Single-user Basic Auth credentials (stored as salted PBKDF2 hash after save) |
| \`port\` | \`${port}\` | HTTP/WebDAV listen port (changing restarts the listener live) |
| \`root\` | \`${cfg.rootMode === 'manual' ? cfg.manualRoot : 'auto'}\` | Auto-picks primary detected USB mount or accepts a validated manual mount path |
| \`readOnly\` | \`${cfg.readOnly ? 'true' : 'false'}\` | Blocks \`PUT\`, \`DELETE\`, \`MKCOL\`, \`COPY\`, \`MOVE\`, \`PROPPATCH\`, and \`LOCK\` |
| \`maxClients\` | \`${maxClients}\` | Caps concurrent active TCP connections (\`server.maxConnections\`) |
| \`idleSec\` | \`${cfg.idleSec}\` | Drops idle keep-alive sockets after inactivity (\`0\` disables) |
| \`streamHwmKb\` | \`${hwm}\` | Read/write stream \`highWaterMark\` buffer size in KiB (\`16\`–\`128\`) |
| \`lockTtlSec\` | \`${lockTtl}\` | Expiration window for in-memory WebDAV write locks (capped at \`64\` active locks) |

## Supported WebDAV Methods

| Method | Behavior |
| :--- | :--- |
| \`OPTIONS\` | Advertises \`DAV: 1, 2\`, \`MS-Author-Via: DAV\`, and \`Accept-Ranges: bytes\` |
| \`PROPFIND\` | Supports \`Depth: 0\` and \`Depth: 1\` via streaming chunked \`207 Multi-Status\` XML (\`Depth: infinity\` rejected with \`403\`) |
| \`GET\` / \`HEAD\` | Streams files with \`ETag\`, \`Last-Modified\`, and \`206 Partial Content\` byte-range seeking (plus HTML directory index in browsers) |
| \`PUT\` | Handles \`Expect: 100-continue\` auth/path preflight and streams uploads directly to USB storage |
| \`MKCOL\` / \`DELETE\` | Creates folders and safely removes files or directories without following external symlinks |
| \`COPY\` / \`MOVE\` | Renames in-place or falls back to \`${hwm} KiB\` streamed copy + cleanup across mount boundaries |
| \`PROPPATCH\` | Benign \`207 Multi-Status\` response for macOS Finder / Windows Explorer metadata calls |
| \`LOCK\` / \`UNLOCK\` | Lightweight in-memory exclusive/shared write locks with \`If\` and \`Lock-Token\` validation |

## Connecting Clients

Replace \`TV_IP\` with your Samsung TV's local IP address (visible in TV Network Settings or the Vetro status banner):

- **macOS Finder**: Press \`Cmd + K\` and connect to \`http://TV_IP:${port}/\`
- **Windows Explorer / Command Prompt**: Map \`http://TV_IP:${port}/\` or \`\\\\TV_IP@${port}\\DavWWWRoot\` (virtual \`/DavWWWRoot\` share root is handled automatically):
  \`\`\`cmd
  net use Z: http://TV_IP:${port} /user:${user} YOUR_PASSWORD
  \`\`\`
- **Browser**: Open \`http://TV_IP:${port}/\` and log in with \`${user}\` to browse/download files directly
- **VLC / Kodi**: Add a WebDAV network source pointing to host \`TV_IP\`, port \`${port}\`, path \`/\`
- **Verify with \`curl\`**:
  \`\`\`bash
  curl -u "${user}:YOUR_PASSWORD" -X PROPFIND -H "Depth: 1" "http://TV_IP:${port}/"
  \`\`\`

> [!TIP]
> Windows Explorer's built-in WebClient service restricts HTTP Basic Auth unless \`BasicAuthLevel\` is set to \`2\` in \`HKLM\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters\`. Third-party clients such as RaiDrive, Cyberduck, WinSCP, VLC, and Kodi work without registry edits.

## Related Projects

- [andrearicci93/vetro](https://github.com/andrearicci93/vetro) — Samsung Tizen TV launcher, debloater, and Vetro Shards runtime
- [luciusrockwing/vetro-ftp-server](https://github.com/luciusrockwing/vetro-ftp-server) — Reference low-RAM USB FTP Shard for Vetro
`;
}
