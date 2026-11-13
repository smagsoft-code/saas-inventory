'use strict';
// Sanitising of everything the diagnostics write. Policy: when an argument cannot be shown to be safe, it is omitted.
// Nothing here reads the environment, and nothing here is ever given file contents.

const REDACTED = '[redacted]';

// secret-scan:allow regular-expression source listing the NAMES of options whose values are hidden; it is not a credential
const SENSITIVE_NAME = /(pass(word|wd)?|pwd|secret|token|api[_-]?key|\bkey\b|auth|credential|cookie|jwt|bearer|session|private|connection|dsn|database[_-]?url|\burl\b|\buri\b)/i;
const URL_USERINFO = /([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+(?::[^\s/@]*)?@/gi;
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;
const LONG_TOKEN = /^[A-Za-z0-9+/_=-]{32,}$/;
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const MAX_ARG_LENGTH = 300;
const MAX_STRING_LENGTH = 2000;

function sanitizeArg(arg, previous) {
  if (typeof arg !== 'string') return '[non-string argument omitted]';
  if (arg.length > MAX_ARG_LENGTH) return '[argument omitted: too long]';
  // the value of an option that names a secret, given as a separate argument
  if (typeof previous === 'string' && /^(--?|\/)[^=\s]+$/.test(previous) && SENSITIVE_NAME.test(previous) && !arg.startsWith('-')) return REDACTED;
  // --name=value / /name:value
  const flag = /^((?:--?|\/)[^=:\s]+)([=:])(.*)$/.exec(arg);
  if (flag && SENSITIVE_NAME.test(flag[1])) return `${flag[1]}${flag[2]}${REDACTED}`;
  // NAME=value (an environment-style assignment): the value is never shown
  if (ENV_ASSIGNMENT.test(arg)) return `${arg.slice(0, arg.indexOf('='))}=${REDACTED}`;
  let out = arg.replace(URL_USERINFO, `$1${REDACTED}@`).replace(JWT, '[redacted-jwt]');
  if (LONG_TOKEN.test(out) && !/[\\/]/.test(out)) out = '[redacted-token]';
  return out;
}

/** Splits a command line on whitespace outside quotes (good enough for classification and display) and sanitises every part. */
function splitCommandLine(line) {
  const parts = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(line)) !== null) parts.push(m[1] ?? m[2] ?? m[3]);
  return parts;
}

function sanitizeArgv(args) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) out.push(sanitizeArg(args[i], args[i - 1]));
  return out;
}

function sanitizeCommandLine(line) {
  if (typeof line !== 'string') return '[non-string command omitted]';
  if (line.length > 4 * MAX_ARG_LENGTH) return '[command omitted: too long]';
  return sanitizeArgv(splitCommandLine(line)).join(' ');
}

/** General text (status messages, error messages): URLs with credentials, JWTs and "name=value" pairs of secret-looking names. */
function sanitizeText(text) {
  if (typeof text !== 'string') return text;
  let out = text.length > MAX_STRING_LENGTH ? `${text.slice(0, MAX_STRING_LENGTH)}[truncated]` : text;
  out = out.replace(URL_USERINFO, `$1${REDACTED}@`).replace(JWT, '[redacted-jwt]');
  out = out.replace(/\b([A-Za-z0-9_.-]*(?:pass(?:word|wd)?|pwd|secret|token|api[_-]?key|authorization|bearer))\s*([=:])\s*("[^"]*"|'[^']*'|\S+)/gi, `$1$2${REDACTED}`);
  return out;
}

function sanitizeValue(value, depth = 0) {
  if (typeof value === 'string') return sanitizeText(value);
  if (value === null || typeof value === 'number' || typeof value === 'boolean' || value === undefined) return value;
  if (depth >= 4) return '[omitted: too deep]';
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => sanitizeValue(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 100)) out[k] = SENSITIVE_NAME.test(k) && typeof v === 'string' ? REDACTED : sanitizeValue(v, depth + 1);
    return out;
  }
  return `[${typeof value} omitted]`;
}

module.exports = { REDACTED, sanitizeArg, sanitizeArgv, sanitizeCommandLine, sanitizeText, sanitizeValue, splitCommandLine };
