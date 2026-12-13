'use client';

import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { WebDavPluginConfig } from '@/lib/webdav-types';

interface InstallGuideViewProps {
  config: WebDavPluginConfig;
  sha256: string;
  bundleFilename: string;
  onDownloadBundle: () => void;
}

export default function InstallGuideView({
  config,
  sha256,
  bundleFilename,
  onDownloadBundle,
}: InstallGuideViewProps) {
  const [tvIp, setTvIp] = useState('192.168.1.50');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cleanIp = tvIp.trim() || '192.168.1.50';
  const davUrl = `http://${cleanIp}:${config.port}/`;
  const windowsUnc = `\\\\${cleanIp}@${config.port}\\DavWWWRoot`;
  const netUseCmd = `net use Z: ${davUrl.slice(0, -1)} /user:${config.user} ${config.password}`;
  const curlCmd = `curl -u "${config.user}:${config.password}" -X PROPFIND -H "Depth: 1" "${davUrl}"`;

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard denied
    }
  };

  const downloadSha256 = () => {
    const content = `${sha256}  ${bundleFilename}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bundleFilename}.sha256`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-[#0F172A] [text-wrap:balance] sm:text-3xl">
            Install on Samsung TV &amp; Connect Clients
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
            Deployment steps for Samsung QA43Q65BAKXXT (Tizen 6.5) with Vetro Shards and client mount strings.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadBundle}
          className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
        >
          <Download className="h-4 w-4" />
          Download {bundleFilename}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: TV Install Steps & SHA-256 */}
        <div className="space-y-6 lg:col-span-6">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              01. Upload Shard into Vetro
            </h2>
            <ol className="mt-4 space-y-3 text-sm text-[#475569]">
              <li>
                <span className="font-semibold text-[#0F172A]">1.</span> Open Vetro on your browser and navigate to{' '}
                <span className="font-medium text-[#0F172A]">Vetro Shards</span>.
              </li>
              <li>
                <span className="font-semibold text-[#0F172A]">2.</span> Toggle{' '}
                <span className="font-medium text-[#0F172A]">Developer mode</span> ON (required for local unsigned `.vplugin` files).
              </li>
              <li>
                <span className="font-semibold text-[#0F172A]">3.</span> Click{' '}
                <span className="font-medium text-[#0F172A]">Add a plugin &rarr; or from a file</span> and select{' '}
                <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-xs text-[#0F172A]">
                  {bundleFilename}
                </code>
                .
              </li>
              <li>
                <span className="font-semibold text-[#0F172A]">4.</span> Switch the{' '}
                <span className="font-medium text-[#0F172A]">{config.name}</span> toggle ON, open the{' '}
                <span className="font-medium text-[#0F172A]">{config.uiLabel}</span> tab, click{' '}
                <span className="font-medium text-[#0F172A]">Detect USB</span> to verify your HDD path, and set a non-default password.
              </li>
            </ol>

            <div className="mt-6 border-t border-[#E2E8F0] pt-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#0F172A]">
                  SHA-256 Integrity Checksum
                </span>
                <button
                  type="button"
                  onClick={downloadSha256}
                  className="text-xs font-medium text-[#2563EB] hover:underline"
                >
                  Download .sha256
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                <code className="truncate font-mono text-xs tabular-nums text-[#0F172A]">
                  {sha256 || 'Computing...'}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('sha', sha256)}
                  className="shrink-0 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
                >
                  {copiedId === 'sha' ? (
                    <Check className="h-4 w-4 text-[#16A34A]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              02. Windows WebClient HTTP Note
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Windows Explorer allows Basic Auth over plain HTTP WebDAV on LAN only if{' '}
              <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-xs text-[#0F172A]">
                BasicAuthLevel
              </code>{' '}
              is set to <code className="font-mono text-xs">2</code> in{' '}
              <code className="font-mono text-xs">
                HKLM\SYSTEM\CurrentControlSet\Services\WebClient\Parameters
              </code>{' '}
              (or use RaiDrive / Cyberduck / WinSCP without changing Windows Registry).
            </p>
          </div>
        </div>

        {/* Right: Client Mount Builder */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-6">
          <h2 className="text-base font-semibold text-[#0F172A]">
            03. LAN Client Mount Generator
          </h2>
          <p className="mt-1 text-xs text-[#475569]">
            Enter your Samsung TV&apos;s LAN IP address to generate ready-to-paste mount commands.
          </p>

          <div className="mt-4">
            <label
              htmlFor="tv-ip-input"
              className="block text-xs font-medium text-[#0F172A]"
            >
              Samsung TV IP Address
            </label>
            <input
              id="tv-ip-input"
              type="text"
              value={tvIp}
              onChange={(e) => setTvIp(e.target.value)}
              placeholder="192.168.1.50"
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div className="mt-6 space-y-4">
            {[
              {
                id: 'finder',
                title: 'macOS Finder (Cmd + K) / VLC / Kodi',
                value: davUrl,
              },
              {
                id: 'unc',
                title: 'Windows Explorer UNC Path',
                value: windowsUnc,
              },
              {
                id: 'netuse',
                title: 'Windows Command Prompt (Map Z:)',
                value: netUseCmd,
              },
              {
                id: 'curl',
                title: 'Verify Directory Listing with curl',
                value: curlCmd,
              },
            ].map((item) => (
              <div key={item.id} className="border-t border-[#E2E8F0] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#0F172A]">
                    {item.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(item.id, item.value)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="mt-1.5 overflow-x-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 font-mono text-xs text-[#0F172A]">
                  {item.value}
                </pre>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
