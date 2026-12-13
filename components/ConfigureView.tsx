'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { RamBudgetEstimate, WebDavPluginConfig } from '@/lib/webdav-types';
import { ConfigValidationError } from '@/lib/webdav-validator';

interface ConfigureViewProps {
  config: WebDavPluginConfig;
  errors: ConfigValidationError[];
  ram: RamBudgetEstimate;
  onChange: <K extends keyof WebDavPluginConfig>(
    key: K,
    value: WebDavPluginConfig[K]
  ) => void;
}

export default function ConfigureView({
  config,
  errors,
  ram,
  onChange,
}: ConfigureViewProps) {
  const errFor = (field: keyof WebDavPluginConfig) =>
    errors.find((e) => e.field === field)?.message;

  const isDefaultCreds = config.user === 'tv' && config.password === 'tv';

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E8F0] pb-6">
        <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-[#0F172A] [text-wrap:balance] sm:text-3xl">
          Configure USB WebDAV Shard Defaults
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
          Tailored for Samsung SmartTV QA43Q65BAKXXT (Tizen 6.5) running Vetro.
          All settings can also be changed live later inside the TV&apos;s WebDAV tab.
        </p>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-8 xl:grid-cols-12">
        {/* Left: Configuration Form */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 xl:col-span-7">
          {/* Section 1: Identity & Auth */}
          <div id="identity" className="scroll-mt-24 pb-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              01. Shard Identity &amp; Authentication
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Single-user HTTP Basic Auth. Saved passwords on the TV are stored only as salted PBKDF2-SHA256 hashes.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cfg-user"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Default Username
                </label>
                <input
                  id="cfg-user"
                  type="text"
                  value={config.user}
                  onChange={(e) => onChange('user', e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('user') && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('user')}</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-password"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Initial Password
                </label>
                <input
                  id="cfg-password"
                  type="text"
                  value={config.password}
                  onChange={(e) => onChange('password', e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('password') ? (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('password')}</span>
                  </p>
                ) : isDefaultCreds ? (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#D97706]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Default tv/tv set — change before exposing on shared Wi-Fi.</span>
                  </p>
                ) : (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#16A34A]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Custom credential configured.</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-port"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  WebDAV Listen Port
                </label>
                <input
                  id="cfg-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={config.port}
                  onChange={(e) =>
                    onChange('port', parseInt(e.target.value || '0', 10))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('port') && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('port')}</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-id"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Shard ID &amp; Version
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="cfg-id"
                    type="text"
                    value={config.id}
                    onChange={(e) => onChange('id', e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                  />
                  <input
                    aria-label="Plugin Version"
                    type="text"
                    value={config.version}
                    onChange={(e) => onChange('version', e.target.value)}
                    className="h-10 w-24 shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
                {errFor('id') && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('id')}</span>
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="cfg-description"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    Manifest Description
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      config.description.trim().length > 160
                        ? 'font-medium text-[#DC2626]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {config.description.trim().length}/160 chars
                  </span>
                </div>
                <input
                  id="cfg-description"
                  type="text"
                  maxLength={160}
                  value={config.description}
                  onChange={(e) => onChange('description', e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('description') && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('description')}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: USB Auto-Detection */}
          <div id="usb-detection" className="scroll-mt-24 border-t border-[#E2E8F0] py-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              02. USB HDD Detection &amp; Access Policy
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Reads /proc/mounts first, then scans /dtv/usb, /opt/media/USBDrive*, /media, and /mnt with fs.realpath symlink containment.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                <button
                  type="button"
                  onClick={() => onChange('rootMode', 'auto')}
                  className={`h-8 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                    config.rootMode === 'auto'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Auto-detect primary USB
                </button>
                <button
                  type="button"
                  onClick={() => onChange('rootMode', 'manual')}
                  className={`h-8 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                    config.rootMode === 'manual'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Manual mount path
                </button>
              </div>

              <label className="inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-[#E2E8F0] px-3.5 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={config.readOnly}
                  onChange={(e) => onChange('readOnly', e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
                />
                <span>Start in Read-Only mode</span>
              </label>
            </div>

            {config.rootMode === 'manual' && (
              <div className="mt-4">
                <label
                  htmlFor="cfg-manual-root"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Manual USB Mount Path
                </label>
                <input
                  id="cfg-manual-root"
                  type="text"
                  value={config.manualRoot}
                  onChange={(e) => onChange('manualRoot', e.target.value)}
                  placeholder="/dtv/usb/sda1"
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('manualRoot') && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errFor('manualRoot')}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Section 3: Low-RAM & Client Compatibility */}
          <div className="border-t border-[#E2E8F0] pt-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              03. Memory Discipline &amp; WebDAV Protocol
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Strict stream watermarks and connection caps keep Vetro responsive during 4K media streaming.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="cfg-stream"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Stream Buffer (KiB)
                </label>
                <input
                  id="cfg-stream"
                  type="number"
                  min={16}
                  max={128}
                  step={16}
                  value={config.streamHwmKb}
                  onChange={(e) =>
                    onChange('streamHwmKb', parseInt(e.target.value || '32', 10))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('streamHwmKb') && (
                  <p className="mt-1 text-xs text-[#DC2626]">{errFor('streamHwmKb')}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-clients"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Max Sockets
                </label>
                <input
                  id="cfg-clients"
                  type="number"
                  min={1}
                  max={12}
                  value={config.maxClients}
                  onChange={(e) =>
                    onChange('maxClients', parseInt(e.target.value || '4', 10))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
                {errFor('maxClients') && (
                  <p className="mt-1 text-xs text-[#DC2626]">{errFor('maxClients')}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-idle"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Idle Timeout (s)
                </label>
                <input
                  id="cfg-idle"
                  type="number"
                  min={0}
                  max={86400}
                  value={config.idleSec}
                  onChange={(e) =>
                    onChange('idleSec', parseInt(e.target.value || '120', 10))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-lock-ttl"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Lock TTL (s)
                </label>
                <input
                  id="cfg-lock-ttl"
                  type="number"
                  min={30}
                  max={3600}
                  value={config.lockTtlSec}
                  onChange={(e) =>
                    onChange('lockTtlSec', parseInt(e.target.value || '300', 10))
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm tabular-nums text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-3">
              <label className="inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-[#E2E8F0] px-3.5 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={config.enableLocks}
                  onChange={(e) => onChange('enableLocks', e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
                />
                <span>Enable LOCK / UNLOCK (macOS Finder &amp; Windows write support)</span>
              </label>

              <label className="inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-[#E2E8F0] px-3.5 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={config.enableRange}
                  onChange={(e) => onChange('enableRange', e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
                />
                <span>Enable HTTP Range 206 seeking (VLC / Kodi)</span>
              </label>
            </div>
          </div>
        </div>

        {/* Right: RAM Budget & Comparison Table */}
        <div className="flex flex-col gap-6 xl:col-span-5">
          <div id="memory-budget" className="scroll-mt-24 rounded-xl border border-[#E2E8F0] bg-white p-6">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-base font-semibold text-[#0F172A]">
                TV Memory Budget Ceiling
              </h2>
              <span className="font-mono text-sm font-semibold tabular-nums text-[#2563EB]">
                {ram.peakTransferRamMb.toFixed(2)} MiB peak
              </span>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              Worst-case incremental RAM overhead added to Vetro when all {config.maxClients} client sockets stream concurrently.
            </p>

            <div className="mt-4 overflow-hidden rounded-lg border border-[#E2E8F0]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                    <th className="px-3 py-2.5">Allocation Pool</th>
                    <th className="px-3 py-2.5 text-right">Budget</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-xs">
                  <tr className="h-10">
                    <td className="px-3 text-[#0F172A]">
                      Stream I/O Pipes ({config.maxClients} &times; 2 &times; {config.streamHwmKb} KiB)
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-[#0F172A]">
                      {ram.streamSocketKb} KiB
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#0F172A]">
                      PROPFIND XML Line Buffer (64 KiB cap)
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-[#0F172A]">
                      {ram.xmlStreamLineKb} KiB
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#0F172A]">
                      In-Memory Lock Table (max 64 locks)
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-[#0F172A]">
                      {ram.lockTableKb} KiB
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#0F172A]">
                      Mount Cache, IP Fail Map &amp; 30-Line Log
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-[#0F172A]">
                      {ram.mountAndLogCacheKb} KiB
                    </td>
                  </tr>
                  <tr className="h-10 bg-[#F8FAFC] font-medium">
                    <td className="px-3 text-[#0F172A]">Total Overhead Ceiling</td>
                    <td className="px-3 text-right font-mono tabular-nums text-[#0F172A]">
                      {ram.totalOverheadKb} KiB
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div id="ftp-comparison" className="scroll-mt-24 flex-1 rounded-xl border border-[#E2E8F0] bg-white p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0F172A]">
                WebDAV vs. Reference FTP Shard
              </h2>
              <a
                href="https://github.com/luciusrockwing/vetro-ftp-server"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-[#2563EB] hover:underline"
              >
                <span>luciusrockwing/vetro-ftp-server</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              Retains the safety and low-RAM footprint of{' '}
              <a
                href="https://github.com/luciusrockwing/vetro-ftp-server"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#0F172A] underline decoration-[#CBD5E1] underline-offset-2 hover:text-[#2563EB]"
              >
                ftp-server-0.2.1
              </a>{' '}
              while upgrading protocol ergonomics.
            </p>

            <div className="mt-4 overflow-hidden rounded-lg border border-[#E2E8F0]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#475569]">
                    <th className="px-3 py-2.5">Capability</th>
                    <th className="px-3 py-2.5">This WebDAV Shard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  <tr className="h-10">
                    <td className="px-3 text-[#475569]">Port &amp; NAT</td>
                    <td className="px-3 font-medium text-[#0F172A]">
                      Single TCP port ({config.port}) — no PASV port range
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#475569]">OS Mount</td>
                    <td className="px-3 font-medium text-[#0F172A]">
                      Native R/W in macOS Finder &amp; Windows Explorer
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#475569]">4K Seeking</td>
                    <td className="px-3 font-medium text-[#0F172A]">
                      HTTP Range 206 instant scrub in VLC &amp; Kodi
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#475569]">USB Detect</td>
                    <td className="px-3 font-medium text-[#0F172A]">
                      /proc/mounts + /dtv/usb + /opt/media/USBDrive*
                    </td>
                  </tr>
                  <tr className="h-10">
                    <td className="px-3 text-[#475569]">Runtime</td>
                    <td className="px-3 font-medium text-[#0F172A]">
                      Pure ES5 Node built-ins, 0 dependencies
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
