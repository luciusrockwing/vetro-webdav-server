'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Cpu,
  HardDrive,
  RotateCcw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  DEFAULT_PLUGIN_CONFIG,
  WebDavPluginConfig,
} from '@/lib/webdav-types';
import { buildPluginPackage } from '@/lib/webdav-generator';
import {
  estimateRamBudget,
  runComplianceChecks,
  validateConfig,
} from '@/lib/webdav-validator';
import ConfigureView from './ConfigureView';

const SECTION_LINKS = [
  { id: 'identity', label: 'Identity & Auth', icon: ShieldCheck },
  { id: 'usb-detection', label: 'USB Detection', icon: HardDrive },
  { id: 'memory-budget', label: 'Memory Budget', icon: Cpu },
  { id: 'ftp-comparison', label: 'FTP Comparison', icon: Scale },
];

export default function WebDavStudio() {
  const [config, setConfig] = useState<WebDavPluginConfig>(DEFAULT_PLUGIN_CONFIG);
  const [activeSection, setActiveSection] = useState<string>('identity');

  const errors = useMemo(() => validateConfig(config), [config]);
  const pkg = useMemo(() => buildPluginPackage(config), [config]);
  const vpluginText = useMemo(() => JSON.stringify(pkg), [pkg]);
  const checks = useMemo(() => runComplianceChecks(pkg, config), [pkg, config]);
  const ram = useMemo(() => estimateRamBudget(config), [config]);

  const bundleKb = (new Blob([vpluginText]).size / 1024).toFixed(1);
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;

  const handleChange = <K extends keyof WebDavPluginConfig>(
    key: K,
    value: WebDavPluginConfig[K]
  ) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleReset = () => {
    setConfig(DEFAULT_PLUGIN_CONFIG);
  };

  const jumpTo = (id: string) => {
    setActiveSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#identity"
            onClick={(e) => {
              e.preventDefault();
              jumpTo('identity');
            }}
            className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            WebDAV Shard Studio
          </a>

          {/* Zone 2: 4 clean single-line text navigation links */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-6 md:flex"
          >
            {SECTION_LINKS.map((item) => {
              const active = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    jumpTo(item.id);
                  }}
                  className={`shrink-0 whitespace-nowrap border-b-2 py-1 text-sm font-medium transition-colors ${
                    active
                      ? 'border-[#2563EB] text-[#0F172A]'
                      : 'border-transparent text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              <RotateCcw className="h-4 w-4 text-[#475569]" />
              Reset defaults
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Canvas: Sidebar + Main Viewport */}
      <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
        {/* Left Sidebar (260px) */}
        <aside className="hidden w-[260px] shrink-0 border-r border-[#E2E8F0] bg-white lg:block">
          <div className="sticky top-[65px] space-y-6 p-6">
            <nav aria-label="Workspace sections" className="space-y-1">
              {SECTION_LINKS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpTo(item.id)}
                    className={`flex h-10 w-full items-center gap-3 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-[#E2E8F0] pt-5">
              <p className="text-xs font-semibold text-[#0F172A]">
                Target Profile
              </p>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">TV Model</dt>
                  <dd className="font-mono text-[#0F172A]">QA43Q65BAKXXT</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">Platform</dt>
                  <dd className="font-mono text-[#0F172A]">Tizen 6.5 · Vetro</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">Listen Port</dt>
                  <dd className="font-mono tabular-nums text-[#0F172A]">
                    {config.port}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">Stream HWM</dt>
                  <dd className="font-mono tabular-nums text-[#0F172A]">
                    {config.streamHwmKb} KiB
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">Peak Buffer</dt>
                  <dd className="font-mono tabular-nums text-[#0F172A]">
                    {ram.peakTransferRamMb.toFixed(2)} MiB
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#475569]">Bundle Size</dt>
                  <dd className="font-mono tabular-nums text-[#0F172A]">
                    {bundleKb} KiB
                  </dd>
                </div>
              </dl>
            </div>

            <div className="border-t border-[#E2E8F0] pt-5">
              <p className="text-xs font-semibold text-[#0F172A]">
                Readiness Summary
              </p>
              <p
                className={`mt-1.5 text-xs font-medium ${
                  failCount > 0 || errors.length > 0
                    ? 'text-[#DC2626]'
                    : warnCount > 0
                    ? 'text-[#D97706]'
                    : 'text-[#16A34A]'
                }`}
              >
                {failCount > 0 || errors.length > 0
                  ? `${failCount + errors.length} issue(s) need attention`
                  : warnCount > 0
                  ? `${checks.length - warnCount}/${checks.length} passed · ${warnCount} notice`
                  : `${checks.length}/${checks.length} checks passed`}
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                Strict ES5 · Zero npm deps · Realpath sandboxed
              </p>
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="min-w-0 flex-1 p-6 sm:p-8 lg:p-10">
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            <ConfigureView
              config={config}
              errors={errors}
              ram={ram}
              onChange={handleChange}
            />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
