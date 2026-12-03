export const REDOC_SCRIPT = "https://cdn.jsdelivr.net/npm/redoc@2.4.0/bundles/redoc.standalone.js";
export const REDOC_INTEGRITY = "sha384-4v3wCasB17vfeckkA8KRSPd9Lc58k/TgMXEcNFq0jeMRGcwHUunHDHkTHo+q2XZ3";
export const REDOC_POLICY = [
  "default-src 'none'",
  "script-src https://cdn.jsdelivr.net 'unsafe-eval'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data:",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "worker-src blob:",
].join("; ");

export function redocPage(specUrl: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Collab API reference</title>
<style>body { margin: 0; }</style>
</head>
<body>
<redoc spec-url="${specUrl}" hide-download-button="false" expand-responses="200,201,202"></redoc>
<script src="${REDOC_SCRIPT}" integrity="${REDOC_INTEGRITY}" crossorigin="anonymous"></script>
</body>
</html>
`;
}
