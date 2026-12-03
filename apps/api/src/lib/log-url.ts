export function withoutToken(url: string): string {
  return url.replace(/([?&](?:token|code|state)=)[^&]*/g, "$1***");
}
