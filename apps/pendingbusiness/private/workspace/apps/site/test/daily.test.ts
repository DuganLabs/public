import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
// @ts-expect-error — plain ESM build script, no declaration file.
import { renderPartials } from '../scripts/partials.mjs';

it('changes a fictional deadline without submitting or carrying results across a mismatch', async () => {
  const html = renderPartials(await readFile('src/app.html', 'utf8'));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const section = doc.querySelector('#daily-liquidity')!;
  const monthly = doc.querySelector<HTMLElement>('#scenario-form')!;
  const magi = doc.querySelector<HTMLElement>('#wf-magi')!;
  document.body.replaceChildren(monthly, magi, section);
  const monthlyInput = document.querySelector<HTMLInputElement>('#greenput-input')!;
  monthlyInput.value = '1234.56';
  const deadline = document.querySelector<HTMLElement>('#daily-deadline')!;
  const summary = document.querySelector('#daily-result')!;
  const panel = document.querySelector<HTMLElement>('#daily-case')!;
  const choose = (name: string) =>
    document.querySelector<HTMLButtonElement>(`#daily-control button[value="${name}"]`)!.click();
  const setDue = (date: string) => {
    const button = deadline.querySelector<HTMLButtonElement>(`button[value="${date}"]`)!;
    expect(button.type).toBe('button');
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(deadline.querySelectorAll('[aria-pressed=true]')).toHaveLength(1);
  };
  expect(panel.hidden).toBe(true);
  expect(deadline.hidden).toBe(true);
  expect(deadline.getAttribute('aria-labelledby')).toBe('daily-due-label');
  // The example must work even when the unrelated dashboard reads fail.
  const request = vi.fn(async (url: string) =>
    url === '/api/scenario'
      ? Response.json({
          inputs: { greenputMonthlyNet: 1234.56 },
          waterfall: {
            grossIn: 1234.56,
            taxReserve: 100,
            fixedObligations: 200,
            liquidityReserve: 50,
            debtAvalanche: { liabilityId: null, amount: 0 },
            discretionary: 884.56,
            shortfall: 0,
          },
          nextThreshold: null,
          magiProjection: 12000,
        })
      : new Response(null, { status: 503 }),
  );
  vi.stubGlobal('fetch', request);
  try {
    await import('../src/main.js');
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith('/api/scenario', expect.anything()),
    );
    await vi.waitFor(() => expect(magi.textContent).toBe('$12,000'));
    request.mockClear();
    choose('settled');
    expect(panel.hidden).toBe(false);
    expect(deadline.hidden).toBe(false);
    expect(deadline.querySelector('[aria-pressed=true]')?.textContent).toBe('March 1');
    expect(summary.textContent).toContain('at or above the floor');
    setDue('2028-02-29');
    expect(summary.textContent).toMatch(/\$130\.00.*bill first.*\$10\.00 below.*2028-02-29/);
    expect(summary.textContent).not.toContain('pending');
    expect(document.querySelector('#daily-comparison caption')?.textContent).toContain(
      'February 29',
    );
    choose('pending');
    expect(summary.textContent).toMatch(/pending deposit.*2028-02-29/);
    choose('mismatch');
    for (const date of ['2028-02-29', '2028-03-01']) {
      setDue(date);
      expect(summary.textContent).toMatch(/\$0\.01.*unknown/);
      expect(section.querySelector('#daily-comparison')?.hasAttribute('hidden')).toBe(true);
      expect(section.querySelector('#daily-rows')?.hasAttribute('hidden')).toBe(true);
      expect(section.textContent).not.toMatch(/\$130\.00|\$10\.00|same daily lows/);
    }
    choose('mismatch');
    expect(summary.textContent).toBe('');
    expect(panel.hidden).toBe(true);
    expect(deadline.hidden).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(monthlyInput.value).toBe('1234.56');
    expect(magi.textContent).toBe('$12,000');
  } finally {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
