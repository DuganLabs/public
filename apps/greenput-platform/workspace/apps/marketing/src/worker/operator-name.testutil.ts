/**
 * The operator's name may appear in exactly two places: the footer byline
 * and the Organization JSON-LD legalName. This removes both so a test can
 * assert the name is absent from everything else (body copy, nav, meta).
 */
export function withoutAllowedOperatorName(html: string): string {
  return html
    .replace(/<footer\b[\s\S]*?<\/footer>/g, '<footer></footer>')
    .replace(
      /<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g,
      '<script></script>',
    );
}
