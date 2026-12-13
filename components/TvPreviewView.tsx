'use client';

import React, { useState } from 'react';
import { HardDrive, RefreshCw, Save } from 'lucide-react';
import { WebDavPluginConfig } from '@/lib/webdav-types';

interface TvPreviewViewProps {
  config: WebDavPluginConfig;
}

const SIMULATED_MOUNTS = [
  '/dtv/usb/sda1',
  '/opt/media/USBDrive1',
];

export default function TvPreviewView({ config }: TvPreviewViewProps) {
  const [simUser, setSimUser] = useState(config.user);
  const [simPass, setSimPass] = useState('');
  const [simPort, setSimPort] = useState(String(config.port));
  const [simRoot, setSimRoot] = useState(
    config.rootMode === 'manual' ? config.manualRoot : 'auto'
  );
  const [simReadOnly, setSimReadOnly] = useState(config.readOnly);
  const [simMaxClients, setSimMaxClients] = useState(String(config.maxClients));
  const [simIdle, setSimIdle] = useState(String(config.idleSec));
  const [simHwm, setSimHwm] = useState(String(config.streamHwmKb));
  const [simLockTtl, setSimLockTtl] = useState(String(config.lockTtlSec));
  const [simLocks, setSimLocks] = useState(config.enableLocks);
  const [simRange, setSimRange] = useState(config.enableRange);
  const [hasPassword, setHasPassword] = useState(config.password !== 'tv');
  const [detectedMounts, setDetectedMounts] = useState<string[]>([
    '/dtv/usb/sda1',
  ]);
  const [activeMount, setActiveMount] = useState<string>('/dtv/usb/sda1');
  const [msg, setMsg] = useState<string>('');
  const [events, setEvents] = useState<string[]>([
    '12-12 18:50:12  listening on port ' + config.port,
    '12-12 18:50:12  mounted /dtv/usb/sda1 via /proc/mounts',
  ]);

  const nowStamp = () => {
    const d = new Date();
    const p = (n: number) => (n < 10 ? '0' + n : String(n));
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
      d.getMinutes()
    )}:${p(d.getSeconds())}`;
  };

  const handleDetectUsb = () => {
    setDetectedMounts(SIMULATED_MOUNTS);
    setSimRoot(SIMULATED_MOUNTS[0]);
    setActiveMount(SIMULATED_MOUNTS[0]);
    setMsg('Detected 2 USB mounts.');
    setEvents((prev) => [
      `${nowStamp()}  usb scan found ${SIMULATED_MOUNTS.join(', ')}`,
      ...prev.slice(0, 29),
    ]);
  };

  const handleSaveSim = (e: React.FormEvent) => {
    e.preventDefault();
    const portNum = parseInt(simPort, 10);
    if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
      setMsg('Error: Port must be 1 to 65535');
      return;
    }
    if (simPass) {
      if (simPass.length < 4) {
        setMsg('Error: Password must be 4 to 64 characters');
        return;
      }
      setHasPassword(true);
      setSimPass('');
    }
    if (simRoot !== 'auto') {
      setActiveMount(simRoot);
    } else {
      setActiveMount(detectedMounts[0] || '/dtv/usb/sda1');
    }
    const restarted = portNum !== config.port;
    setMsg(restarted ? 'Saved - WebDAV restarted on new port.' : 'Saved.');
    setEvents((prev) => [
      `${nowStamp()}  settings saved${restarted ? ` (port ${portNum})` : ''}`,
      ...prev.slice(0, 29),
    ]);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E8F0] pb-6">
        <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-[#0F172A] [text-wrap:balance] sm:text-3xl">
          Interactive TV Settings Tab Preview
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
          Simulates the self-contained HTML interface served by route(req, res, &apos;ui&apos;) inside Vetro on your Samsung TV.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {/* Simulated Vetro Dashboard Frame Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3">
          <div className="flex items-center gap-3 text-xs text-[#475569]">
            <span className="font-semibold text-[#0F172A]">Vetro Dashboard</span>
            <span aria-hidden="true">/</span>
            <span>Vetro Shards</span>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-[#2563EB]">{config.uiLabel}</span>
          </div>
          <span className="font-mono text-xs text-[#475569]">
            http://192.168.1.50:8080/plugins/{config.id}/ui
          </span>
        </div>

        <div className="p-6 sm:p-8">
          <div className="max-w-3xl space-y-6">
            <div>
              <h2 className="text-xl font-semibold text-[#0F172A]">
                {config.name}
              </h2>
              <p className="mt-2 font-mono text-xs leading-relaxed text-[#475569]">
                Port {simPort} · user {simUser}
                {!hasPassword ? ' (default credentials)' : ''} · sockets 0 · locks 0 · buf {simHwm} KiB · root {activeMount} · mounts: {detectedMounts.join(', ')}
              </p>
            </div>

            <form onSubmit={handleSaveSim} className="space-y-4 border-t border-[#E2E8F0] pt-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    User
                  </label>
                  <input
                    type="text"
                    value={simUser}
                    onChange={(e) => setSimUser(e.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    Password
                  </label>
                  <input
                    type="password"
                    value={simPass}
                    placeholder="(unchanged)"
                    onChange={(e) => setSimPass(e.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm text-[#0F172A]"
                  />
                  <p className="mt-1 text-xs text-[#475569]">
                    {hasPassword
                      ? 'A password hash is saved - leave blank to keep it.'
                      : 'Defaults active - set a password before real use.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    Port
                  </label>
                  <input
                    type="number"
                    value={simPort}
                    onChange={(e) => setSimPort(e.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm tabular-nums text-[#0F172A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    Root path
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="text"
                      value={simRoot}
                      onChange={(e) => setSimRoot(e.target.value)}
                      className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm text-[#0F172A]"
                    />
                    <button
                      type="button"
                      onClick={handleDetectUsb}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
                    >
                      <HardDrive className="h-3.5 w-3.5 text-[#475569]" />
                      Detect USB
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    Max clients / Idle timeout (s)
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="number"
                      value={simMaxClients}
                      onChange={(e) => setSimMaxClients(e.target.value)}
                      className="h-9 w-24 rounded-md border border-[#E2E8F0] px-3 font-mono text-sm tabular-nums text-[#0F172A]"
                    />
                    <input
                      type="number"
                      value={simIdle}
                      onChange={(e) => setSimIdle(e.target.value)}
                      className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm tabular-nums text-[#0F172A]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A]">
                    Stream buffer (KiB) / Lock TTL (s)
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="number"
                      value={simHwm}
                      onChange={(e) => setSimHwm(e.target.value)}
                      className="h-9 w-24 rounded-md border border-[#E2E8F0] px-3 font-mono text-sm tabular-nums text-[#0F172A]"
                    />
                    <input
                      type="number"
                      value={simLockTtl}
                      onChange={(e) => setSimLockTtl(e.target.value)}
                      className="h-9 w-full rounded-md border border-[#E2E8F0] px-3 font-mono text-sm tabular-nums text-[#0F172A]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs text-[#0F172A]">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={simReadOnly}
                    onChange={(e) => setSimReadOnly(e.target.checked)}
                    className="accent-[#2563EB]"
                  />
                  Read-only
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={simLocks}
                    onChange={(e) => setSimLocks(e.target.checked)}
                    className="accent-[#2563EB]"
                  />
                  Enable LOCK/UNLOCK
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={simRange}
                    onChange={(e) => setSimRange(e.target.checked)}
                    className="accent-[#2563EB]"
                  />
                  Enable Range seeking
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#0F172A] px-4 text-xs font-medium text-white hover:bg-[#1E293B]"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save
                </button>
                {msg && (
                  <span
                    className={`text-xs font-medium ${
                      msg.startsWith('Error') ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }`}
                  >
                    {msg}
                  </span>
                )}
              </div>
            </form>

            <div className="border-t border-[#E2E8F0] pt-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Recent events (simulated)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setEvents((prev) => [
                      `${nowStamp()}  PROPFIND / 207 OK (14 entries)`,
                      ...prev.slice(0, 29),
                    ])
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Simulate client request
                </button>
              </div>
              <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-xs leading-5 text-[#475569]">
                {events.join('\n')}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
