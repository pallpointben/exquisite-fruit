/** URL of an API path, under the base path the app is served from (e.g. /exquisite-fruit/). */
export function apiUrl(path: string): string {
  return `${import.meta.env.BASE_URL}api${path}`;
}
