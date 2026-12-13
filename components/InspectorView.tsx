'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  XCircle,
} from 'lucide-react';
import { ComplianceCheckResult, VetroPluginPackage } from '@/lib/webdav-types';

interface InspectorViewProps {
  pkg: VetroPluginPackage;
  checks: ComplianceCheckResult[];
  vpluginText: string;
}

type FileTab = 'index.js' | 'manifest.json' | 'README.md' | 'bundle.vplugin';

export default function InspectorView({
  pkg,
  checks,
  vpluginText,
}: InspectorViewProps) {
  const [activeFile, setActiveFile] = useState<FileTab>('index.js');
  const [copied, setCopied] = useState(false);

  const fileContent =
    activeFile === 'index.js'
      ? pkg.files['index.js']
      : activeFile === 'README.md'
      ? pkg.files['README.md']
      : activeFile === 'manifest.json'
      ? JSON.stringify(pkg.manifest, null, 2)
      : vpluginText;

  const lines = fileContent.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fileContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard denied
    }
  };

  const handleDownloadFile = () => {
    const filename =
      activeFile === 'bundle.vplugin'
        ? `${pkg.manifest.id}-${pkg.manifest.version}.vplugin`
        : activeFile;
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E8F0] pb-6">
        <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-[#0F172A] [text-wrap:balance] sm:text-3xl">
          Generated Shard Inspector &amp; ES5 Compliance
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#475569]">
          Verify every line before deploying to your TV. All files reflect your live configuration defaults.
        </p>
      </div>

      {/* Compliance Checks Table */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white">
        <div className="border-b border-[#E2E8F0] px-6 py-4">
          <h2 className="text-base font-semibold text-[#0F172A]">
            Automated Vetro &amp; Tizen 6.5 Readiness Checks
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                <th className="px-6 py-2.5">Check</th>
                <th className="px-4 py-2.5">Result</th>
                <th className="px-6 py-2.5">Verification Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {checks.map((c) => (
                <tr key={c.id} className="h-11">
                  <td className="px-6 font-medium text-[#0F172A] whitespace-nowrap">
                    {c.label}
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    {c.status === 'pass' && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#16A34A]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Pass
                      </span>
                    )}
                    {c.status === 'warn' && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#D97706]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Notice
                      </span>
                    )}
                    {c.status === 'fail' && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#DC2626]">
                        <XCircle className="h-3.5 w-3.5" />
                        Fail
                      </span>
                    )}
                  </td>
                  <td className="px-6 text-[#475569]">{c.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Code Viewer */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            {(
              ['index.js', 'manifest.json', 'README.md', 'bundle.vplugin'] as FileTab[]
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveFile(tab)}
                className={`h-8 whitespace-nowrap rounded-md px-3 font-mono text-xs font-medium transition-colors ${
                  activeFile === tab
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-xs tabular-nums text-[#475569]">
              {lines.length} lines · {(new Blob([fileContent]).size / 1024).toFixed(1)} KiB
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#475569]" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadFile}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5 text-[#475569]" />
              Save file
            </button>
          </div>
        </div>

        <div className="max-h-[560px] overflow-auto bg-[#0F172A] p-4 font-mono text-xs leading-6 text-[#E2E8F0]">
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-white/5">
                  <td className="w-12 select-none pr-4 text-right tabular-nums text-[#64748B]">
                    {i + 1}
                  </td>
                  <td className="whitespace-pre text-[#F1F5F9]">{line || ' '}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
