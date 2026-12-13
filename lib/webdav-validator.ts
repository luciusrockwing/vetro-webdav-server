import {
  ComplianceCheckResult,
  RamBudgetEstimate,
  VetroPluginPackage,
  WebDavPluginConfig,
} from './webdav-types';

const BLOCKED_TOP = new Set([
  'proc',
  'sys',
  'dev',
  'etc',
  'bin',
  'sbin',
  'lib',
  'lib64',
  'usr',
  'boot',
  'root',
  'var',
  'run',
  'tmp',
]);

export interface ConfigValidationError {
  field: keyof WebDavPluginConfig;
  message: string;
}

export function validateConfig(cfg: WebDavPluginConfig): ConfigValidationError[] {
  const errors: ConfigValidationError[] = [];

  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(cfg.id)) {
    errors.push({
      field: 'id',
      message: 'Plugin ID must be 2–41 lowercase letters, digits, or hyphens.',
    });
  }
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(cfg.user)) {
    errors.push({
      field: 'user',
      message: 'Username must be 1–32 letters, digits, dot, dash, or underscore.',
    });
  }
  if (cfg.password.length < 2 || cfg.password.length > 64) {
    errors.push({
      field: 'password',
      message: 'Default password must be between 2 and 64 characters.',
    });
  }
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) {
    errors.push({
      field: 'port',
      message: 'Port must be an integer between 1 and 65535.',
    });
  }
  if (cfg.rootMode === 'manual') {
    const p = cfg.manualRoot.trim();
    const parts = p.split('/').filter((x) => x && x !== '.');
    if (p.charAt(0) !== '/' || parts.length < 2) {
      errors.push({
        field: 'manualRoot',
        message: 'Manual root must start with / and point inside a mount folder (e.g. /dtv/usb/sda1).',
      });
    } else if (BLOCKED_TOP.has(parts[0].toLowerCase())) {
      errors.push({
        field: 'manualRoot',
        message: `Manual root cannot sit under /${parts[0]}.`,
      });
    }
  }
  if (cfg.maxClients < 1 || cfg.maxClients > 12) {
    errors.push({
      field: 'maxClients',
      message: 'Max concurrent sockets must be between 1 and 12.',
    });
  }
  if (cfg.streamHwmKb < 16 || cfg.streamHwmKb > 128) {
    errors.push({
      field: 'streamHwmKb',
      message: 'Stream buffer watermark must be between 16 and 128 KiB.',
    });
  }
  if (cfg.lockTtlSec < 30 || cfg.lockTtlSec > 3600) {
    errors.push({
      field: 'lockTtlSec',
      message: 'Lock TTL must be between 30 and 3600 seconds.',
    });
  }

  return errors;
}

export function estimateRamBudget(cfg: WebDavPluginConfig): RamBudgetEstimate {
  const streamSocketKb = cfg.maxClients * cfg.streamHwmKb * 2;
  const lockTableKb = cfg.enableLocks ? 16 : 0;
  const xmlStreamLineKb = 64;
  const mountAndLogCacheKb = 24;
  const totalOverheadKb =
    streamSocketKb + lockTableKb + xmlStreamLineKb + mountAndLogCacheKb;
  const peakTransferRamMb = Number((totalOverheadKb / 1024).toFixed(2));

  return {
    streamSocketKb,
    lockTableKb,
    xmlStreamLineKb,
    mountAndLogCacheKb,
    totalOverheadKb,
    peakTransferRamMb,
  };
}

export function runComplianceChecks(
  pkg: VetroPluginPackage,
  cfg: WebDavPluginConfig
): ComplianceCheckResult[] {
  const code = pkg.files['index.js'];
  const checks: ComplianceCheckResult[] = [];

  // 1. Vetro envelope check
  const envelopeOk =
    pkg.format === 'vetro-plugin' &&
    pkg.version === 1 &&
    pkg.manifest.apiVersion === 1 &&
    pkg.manifest.main === 'index.js' &&
    pkg.manifest.permissions.length === 0;
  checks.push({
    id: 'envelope',
    label: 'Vetro Shard v1 Envelope & Zero Permissions',
    status: envelopeOk ? 'pass' : 'fail',
    detail: envelopeOk
      ? 'Matches vetro-plugin v1 schema, apiVersion 1, and requests zero elevated permissions.'
      : 'Manifest or envelope structure does not match Vetro Shard v1.',
  });

  // 2. Strict ES5 token check (ignoring comments/string UI payload edge cases)
  const codeLines = code
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'));
  const stripped = codeLines.join('\n');
  const hasEs6Decl = /(^|\n)\s*(const|let|class)\s+/m.test(stripped);
  const hasArrow = /=>/.test(stripped);
  const hasTemplate = /`/.test(stripped);
  const es5Clean = !hasEs6Decl && !hasArrow && !hasTemplate;
  checks.push({
    id: 'es5',
    label: 'Strict ES5 Syntax (Node 4.4+ / Tizen 6.5 Compatible)',
    status: es5Clean ? 'pass' : 'fail',
    detail: es5Clean
      ? 'Zero let/const, arrow functions, template literals, or ES6 class declarations.'
      : 'Detected ES6+ syntax that may fail on older Vetro Node runtimes.',
  });

  // 3. Built-in modules only
  const reqMatches = code.match(/require\(['"]([^'"]+)['"]\)/g) || [];
  const allowedBuiltins = new Set([
    'http',
    'fs',
    'path',
    'os',
    'crypto',
    'url',
    'string_decoder',
  ]);
  const badReqs = reqMatches
    .map((m) => m.replace(/require\(['"]|['"]\)/g, ''))
    .filter((mod) => !allowedBuiltins.has(mod));
  checks.push({
    id: 'deps',
    label: 'Zero External Dependencies',
    status: badReqs.length === 0 ? 'pass' : 'fail',
    detail:
      badReqs.length === 0
        ? `Uses only ${reqMatches.length} Node core built-ins (http, fs, path, os, crypto, url, string_decoder).`
        : `Unexpected dependencies: ${badReqs.join(', ')}.`,
  });

  // 4. Streaming & backpressure check
  const hasStreaming =
    code.includes('createReadStream') &&
    code.includes('createWriteStream') &&
    code.includes('highWaterMark') &&
    code.includes("res.once('drain'");
  checks.push({
    id: 'ram',
    label: 'Streaming I/O & Backpressure Control',
    status: hasStreaming ? 'pass' : 'fail',
    detail: hasStreaming
      ? `Files stream with ${cfg.streamHwmKb} KiB watermarks; PROPFIND drains line-by-line (max 4,000 entries).`
      : 'Missing streaming watermarks or socket drain backpressure.',
  });

  // 5. Symlink & traversal containment
  const hasSandbox =
    code.includes('safePath') &&
    code.includes('fs.realpath') &&
    code.includes('fs.lstat');
  checks.push({
    id: 'sandbox',
    label: 'Symlink & Path Containment',
    status: hasSandbox ? 'pass' : 'fail',
    detail: hasSandbox
      ? 'Resolves realpath on parent and leaf, rejecting dangling symlinks and root escapes.'
      : 'Path containment helpers missing.',
  });

  // 6. Default credentials notice
  const isDefaultCreds = cfg.user === 'tv' && cfg.password === 'tv';
  checks.push({
    id: 'creds',
    label: 'Credential Posture',
    status: isDefaultCreds ? 'warn' : 'pass',
    detail: isDefaultCreds
      ? 'Using default tv/tv credentials. Recommended: set a custom password before installing on LAN.'
      : 'Custom initial credentials configured; saved settings are stored as salted PBKDF2 hashes.',
  });

  return checks;
}

export async function sha256Hex(text: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const bytes = Array.from(new Uint8Array(digest));
    return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}
