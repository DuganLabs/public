// BaseNative document variants for standalone, printable business records.
// Keep the issuer legible even when the browser cannot display its mark.
export const STANDALONE_DOCUMENT_CSS = `
@layer components {
  [data-bn-document] { overflow-wrap: anywhere; }
  [data-bn-document] [data-bn-issuer] {
    font-weight: 700;
    font-size: 1.125rem;
    line-height: 1.25;
  }
  [data-bn-document] [data-bn-issuer] img { object-fit: contain; }
  [data-bn-document] table {
    inline-size: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  [data-bn-document] caption { text-align: start; }
  [data-bn-document] :is(th, td) {
    padding: var(--spacing-2, .5rem) var(--spacing-3, .75rem);
    border-block-end: 1px solid var(--color-border-separator);
    text-align: start;
    overflow-wrap: normal;
  }
  [data-bn-document] th { font-size: .8125rem; font-weight: 600; }
  [data-bn-document] :is(th, td):not(:first-child) { text-align: end; }
  [data-bn-document] [data-bn-totals] {
    font-variant-numeric: tabular-nums;
    gap: .5rem;
    padding-inline: var(--spacing-3, .75rem);
  }
  [data-bn-document] [data-bn-totals] > div {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: .25rem 1rem;
    justify-content: space-between;
  }
  [data-bn-document] [data-bn-totals] > div:last-child {
    font-size: 1.25rem;
    line-height: 1.3;
  }
  [data-bn-document] [data-bn-totals] dd { color: inherit; }
}
@media print {
  [data-bn-document] [data-bn="bn-button"] { display: none; }
  [data-bn-document] :is(header, table, [data-bn-totals]) { break-inside: avoid; }
}
`;
