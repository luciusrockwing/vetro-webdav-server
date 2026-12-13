# USB WebDAV Server

A minimal, low-memory WebDAV server plugin (**Vetro Shard**) for Samsung Smart TVs running [Vetro](https://github.com/andrearicci93/vetro) on Tizen. Built with pure Node.js core modules (`http`, `fs`, `path`, `os`, `crypto`, `url`, `string_decoder`) in strict ES5 for Node 4.4+ compatibility—with zero npm dependencies, zero external binaries, and zero elevated permissions.

Tested for **Samsung SmartTV QA43Q65BAKXXT (Tizen 6.5)** with external USB HDD storage, sharing the low-RAM streaming and path-safety architecture of [luciusrockwing/vetro-ftp-server](https://github.com/luciusrockwing/vetro-ftp-server).

## One-Click Download

Download the pre-packaged `.vplugin` bundle directly from GitHub Releases and upload it into Vetro:

- **[Download webdav-server-0.1.5.vplugin (Latest Release)](https://github.com/luciusrockwing/vetro-webdav-server/releases/latest/download/webdav-server-0.1.5.vplugin)**
- **[Download webdav-server-0.1.5.vplugin.sha256](https://github.com/luciusrockwing/vetro-webdav-server/releases/latest/download/webdav-server-0.1.5.vplugin.sha256)**
- **[View Release v0.1.5](https://github.com/luciusrockwing/vetro-webdav-server/releases/tag/v0.1.5)**

> [!NOTE]
> Verify the downloaded package against `webdav-server-0.1.5.vplugin.sha256` before installing if transferring over untrusted networks.

## Key Capabilities

- **Predictable Low-RAM Streaming**: File downloads (`GET` / `Range`) and uploads (`PUT`) stream through `32 KiB` `highWaterMark` pipes, and `PROPFIND` directory listings write XML responses sequentially under `drain` backpressure (capped at `4,000` entries).
- **USB HDD Auto-Detection**: Inspects `/proc/mounts` first for real block devices (`/dev/sd*`) and TV mount prefixes, then scans `/dtv/usb`, `/opt/media/USBDrive*`, `/media`, and `/mnt` with a 2-second scan cache and manual override support.
- **Native OS Client Compatibility**: Implements `OPTIONS` (`DAV: 1, 2`, `MS-Author-Via: DAV`), `PROPFIND` (`Depth: 0` / `1`), `PROPPATCH`, `MKCOL`, `PUT`, `DELETE`, `COPY`, `MOVE`, HTTP `Range` (`206 Partial Content`) seeking for VLC/Kodi, and capped in-memory `LOCK` / `UNLOCK` for macOS Finder and Windows Explorer.
- **Security & Path Containment**: HTTP Basic Auth backed by salted PBKDF2-SHA256 password hashes once saved in Vetro settings, per-IP brute-force throttling, and `fs.realpath` parent/leaf symlink containment (blocking traversal and dangling symlink writes).

## Installation on Samsung TV (Vetro)

1. Download **[`webdav-server-0.1.5.vplugin`](https://github.com/luciusrockwing/vetro-webdav-server/releases/latest/download/webdav-server-0.1.5.vplugin)** from the latest release.
2. Open the Vetro dashboard in your browser and go to **Vetro Shards**.
3. Enable **Developer mode** (required for installing local/unsigned `.vplugin` packages).
4. Select **Add a plugin** -> **or from a file** and choose `webdav-server-0.1.5.vplugin`.
5. Switch **USB WebDAV Server** **ON** in Vetro Shards (required before opening its tab or connecting), then click the **WebDAV** tab in Vetro to view the TV's detected LAN URL (`http://TV_IP:8085/`), check USB mounts, restart the server cleanly with **Restart WebDAV**, or update your password.

> [!NOTE]
> Vetro opens the plugin control panel inside its **WebDAV** tab via a session URL (`/plugins/webdav-server/s/<token>/api/ui`). Do not browse directly to `/plugins/webdav-server/ui` on Vetro's port; connect WebDAV clients directly to the TV IP and port shown in the **WebDAV** tab (if `8085` is temporarily held during restart, the server automatically retries binding before reporting status).

> [!WARNING]
> Default initial credentials are `tv` / `tv` over plain HTTP on port `8085`. Change the password in the **WebDAV** tab before using the share on a shared network, and toggle **Read-only** when only streaming media.

## Configuration & Memory Profile

All options are configurable live from Vetro's **WebDAV** tab without editing code:

| Setting | Default | Description |
| :--- | :--- | :--- |
| `user` / `password` | `tv` / `••••` | Single-user Basic Auth credentials (stored as salted PBKDF2 hash after save) |
| `port` | `8085` | HTTP/WebDAV listen port (changing restarts the listener live) |
| `root` | `auto` | Auto-picks primary detected USB mount or accepts a validated manual mount path |
| `readOnly` | `false` | Blocks `PUT`, `DELETE`, `MKCOL`, `COPY`, `MOVE`, `PROPPATCH`, and `LOCK` |
| `maxClients` | `4` | Caps concurrent active TCP connections (`server.maxConnections`) |
| `idleSec` | `120` | Drops idle keep-alive sockets after inactivity (`0` disables) |
| `streamHwmKb` | `32` | Read/write stream `highWaterMark` buffer size in KiB (`16`–`128`) |
| `lockTtlSec` | `300` | Expiration window for in-memory WebDAV write locks (capped at `64` active locks) |

## Supported WebDAV Methods

| Method | Behavior |
| :--- | :--- |
| `OPTIONS` | Advertises `DAV: 1, 2`, `MS-Author-Via: DAV`, and `Accept-Ranges: bytes` |
| `PROPFIND` | Supports `Depth: 0` and `Depth: 1` via streaming chunked `207 Multi-Status` XML (`Depth: infinity` rejected with `403`) |
| `GET` / `HEAD` | Streams files with `ETag`, `Last-Modified`, and `206 Partial Content` byte-range seeking (plus HTML directory index in browsers) |
| `PUT` | Handles `Expect: 100-continue` auth/path preflight and streams uploads directly to USB storage |
| `MKCOL` / `DELETE` | Creates folders and safely removes files or directories without following external symlinks |
| `COPY` / `MOVE` | Renames in-place or falls back to `32 KiB` streamed copy + cleanup across mount boundaries |
| `PROPPATCH` | Benign `207 Multi-Status` response for macOS Finder / Windows Explorer metadata calls |
| `LOCK` / `UNLOCK` | Lightweight in-memory exclusive/shared write locks with `If` and `Lock-Token` validation |

## Connecting Clients

Replace `TV_IP` with your Samsung TV's local IP address (visible in TV Network Settings or the Vetro status banner):

- **macOS Finder**: Press `Cmd + K` and connect to `http://TV_IP:8085/`
- **Windows Explorer / Command Prompt**: Map `http://TV_IP:8085/` or `\\TV_IP@8085\DavWWWRoot` (virtual `/DavWWWRoot` share root is handled automatically):
  ```cmd
  net use Z: http://TV_IP:8085 /user:tv YOUR_PASSWORD
  ```
- **Browser**: Open `http://TV_IP:8085/` and log in with `tv` to browse/download files directly
- **VLC / Kodi**: Add a WebDAV network source pointing to host `TV_IP`, port `8085`, path `/`
- **Verify with `curl`**:
  ```bash
  curl -u "tv:YOUR_PASSWORD" -X PROPFIND -H "Depth: 1" "http://TV_IP:8085/"
  ```

> [!TIP]
> Windows Explorer's built-in WebClient service restricts HTTP Basic Auth unless `BasicAuthLevel` is set to `2` in `HKLM\SYSTEM\CurrentControlSet\Services\WebClient\Parameters`. Third-party clients such as RaiDrive, Cyberduck, WinSCP, VLC, and Kodi work without registry edits.

## Related Projects

- [andrearicci93/vetro](https://github.com/andrearicci93/vetro) — Samsung Tizen TV launcher, debloater, and Vetro Shards runtime
- [luciusrockwing/vetro-ftp-server](https://github.com/luciusrockwing/vetro-ftp-server) — Reference low-RAM USB FTP Shard for Vetro
