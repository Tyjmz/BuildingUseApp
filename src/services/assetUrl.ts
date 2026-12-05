/** Resolves a path under public/ against the deployed base path (for example a GitHub Pages sub-path). */
export function assetUrl(path: string, base?: string): string {
  const resolvedBase = base ?? (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return path;
  const prefix = resolvedBase.endsWith('/') ? resolvedBase : `${resolvedBase}/`;
  return `${prefix}${path.replace(/^\/+/, '')}`;
}

/** Re-bases a stored app-relative URL such as /assets/icons/x.svg, leaving data: and external URLs alone. */
export function resolveStoredAssetUrl(url: string, base?: string): string {
  return url.startsWith('/assets/') ? assetUrl(url, base) : url;
}
