import entries from './brand-domains.json'
export function suggestLogo(url: string) {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, '')
    if (host === 'docs.google.com') {
      const slug = (
        {
          document: 'googledocs',
          spreadsheets: 'googlesheets',
          presentation: 'googleslides',
        } as Record<string, string>
      )[parsed.pathname.split('/')[1]]
      if (slug) return entries.find((e) => e.id === 'brand-' + slug)
    }
    return entries
      .flatMap((entry) =>
        entry.domains
          .filter((domain) => host === domain || host.endsWith('.' + domain))
          .map((domain) => ({ entry, domain })),
      )
      .sort((a, b) => b.domain.length - a.domain.length)[0]?.entry
  } catch {
    return undefined
  }
}
