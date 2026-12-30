import { expect, test } from '@playwright/test';

async function selectComponent(page, type) {
  await page.goto('/builder/');
  await page.locator(`[data-bn-palette-type="${type}"]`).click();
  await page.getByRole('treeitem').getByRole('button').click();
  return page.getByRole('group', { name: 'Property inspector' });
}

async function expectCaret(field, value, position) {
  await expect(field).toBeFocused();
  expect(await field.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd])).toEqual([
    value,
    position,
    position,
  ]);
}

for (const width of [410, 1440]) {
  test.describe(`Builder inspector at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('Title keeps its native selection while the layer, canvas and export update', async ({
      page,
    }) => {
      const inspector = await selectComponent(page, 'hero');
      const title = inspector.getByRole('textbox', { name: 'Title' });
      const heading = page.locator('bn-builder-canvas h1');
      const layer = page.getByRole('treeitem', { selected: true });
      const original = await title.elementHandle();
      const key = (value) => page.keyboard.press(value);
      await title.click();
      await key('ControlOrMeta+a');
      // A single fill() misses the caret reset between actual keystrokes.
      for (const value of ['a', 'ab', 'abc']) {
        await key(value.at(-1));
        await expectCaret(title, value, value.length);
        await expect(layer).toContainText(`— ${value}`);
        await expect(heading).toHaveText(value);
      }
      await key('ArrowLeft');
      await page.keyboard.type('xy');
      await expectCaret(title, 'abxyc', 4);
      await key('Shift+ArrowLeft');
      await key('Shift+ArrowLeft');
      await key('z');
      await expectCaret(title, 'abzc', 3);
      await key('Backspace');
      await expectCaret(title, 'abc', 2);
      await key('Delete');
      await expectCaret(title, 'ab', 2);
      await key('ControlOrMeta+a');
      await key('Backspace');
      await expectCaret(title, '', 0);
      await key('Enter');
      await expectCaret(title, '', 0);
      await key('ControlOrMeta+a');
      await page.keyboard.type('Longer title & more');
      await expectCaret(title, 'Longer title & more', 19);
      expect(await original.evaluate((el) => el === document.activeElement)).toBe(true);
      await expect(heading).toHaveText('Longer title & more');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(title).toHaveValue('Longer title & mor');
      await expect(heading).toHaveText('Longer title & mor');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(title).toHaveValue('Longer title & more');
      await page.getByRole('button', { name: 'Export Code' }).click();
      await expect(page.locator('[data-bn-builder-export-output]')).toContainText(
        'Longer title &amp; more',
      );
    });

    test('paste into a selection and native undo/redo stay in the field', async ({ page }) => {
      const inspector = await selectComponent(page, 'hero');
      const title = inspector.getByRole('textbox', { name: 'Title' });
      await title.click();
      await title.evaluate((el) => el.setSelectionRange(0, 2));
      await page.keyboard.press('ControlOrMeta+c');
      await title.evaluate((el) => el.setSelectionRange(2, 4, 'backward'));
      await page.keyboard.press('ControlOrMeta+v');
      await expectCaret(title, 'TiTie', 4);
      await page.keyboard.press('ControlOrMeta+z');
      await expect(title).toHaveValue('Title');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expectCaret(title, 'TiTie', 4);
      await expect(page.locator('bn-builder-canvas h1')).toHaveText('TiTie');
    });

    test('IME preedit, commit and cancellation preserve the same editing session', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Uses the Chromium IME protocol');
      const inspector = await selectComponent(page, 'hero');
      const title = inspector.getByRole('textbox', { name: 'Title' });
      const cdp = await page.context().newCDPSession(page);
      const compose = (text) =>
        cdp.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
      await title.click();
      await title.evaluate((el) => el.setSelectionRange(1, 4));
      await compose('n');
      await compose('に');
      await expectCaret(title, 'Tにe', 2);
      await cdp.send('Input.insertText', { text: '日本' });
      await expectCaret(title, 'T日本e', 3);
      await compose('a');
      await compose('');
      await expectCaret(title, 'T日本e', 3);
      await expect(page.locator('bn-builder-canvas h1')).toHaveText('T日本e');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(title).toHaveValue('Title');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(title).toHaveValue('T日本e');
    });

    test('text, numeric and signal fields retain focus, labels, and bindings', async ({ page }) => {
      const inspector = await selectComponent(page, 'textarea');
      const name = inspector.getByRole('textbox', { name: 'Name' });
      const placeholder = inspector.getByRole('textbox', { name: 'Placeholder' });
      const rows = inspector.getByRole('spinbutton', { name: 'Rows' });
      const signal = inspector.getByRole('textbox', { name: 'Bound value' });
      await name.click();
      await page.keyboard.type('notes');
      await expectCaret(name, 'notes', 5);
      // A model update to another property must not collapse a range.
      await name.evaluate((el) => el.setSelectionRange(1, 4, 'backward'));
      await page
        .locator('bn-builder')
        .evaluate(({ state }) => state.updateProps(state.selection(), { rows: 8 }));
      await expect(rows).toHaveValue('8');
      await expect(name).toBeFocused();
      expect(
        await name.evaluate((el) => [el.selectionStart, el.selectionEnd, el.selectionDirection]),
      ).toEqual([1, 4, 'backward']);
      await page.keyboard.press('Tab');
      await page.keyboard.type('Type here');
      await expectCaret(placeholder, 'Type here', 9);
      await page.keyboard.press('Tab');
      await expect(rows).toBeFocused();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('12');
      await expect(rows).toHaveValue('12');
      await page.keyboard.press('Tab');
      await page.keyboard.type('noteText');
      await expectCaret(signal, 'noteText', 8);
      const preview = page.locator('bn-builder-canvas textarea');
      await expect(preview).toHaveAttribute('name', 'notes');
      await expect(preview).toHaveAttribute('placeholder', 'Type here');
      await expect(preview).toHaveAttribute('rows', '12');
      await page.getByRole('button', { name: 'Export Code' }).click();
      await expect(page.locator('[data-bn-builder-export-output]')).toContainText(
        '@bind="noteText"',
      );
    });
  });
}
