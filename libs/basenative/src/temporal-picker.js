// This function also ships in the standalone browser bundle. Keep its helpers
// inside the source literal so server minification cannot introduce dependencies.
export const TEMPORAL_PICKER_SOURCE = String.raw`function temporalFormatting(input) {
  const hasDate = input.type !== 'time';
  const hasTime = input.type !== 'date';
  const timePart = value => value.split('T').at(-1) || '';
  const step = Number(input.step) > 0 ? Number(input.step) : 60;
  const bounds = [input.min, input.max].filter(Boolean).map(timePart);
  const boundFractions = input.step === 'any' || step % 1 !== 0 || bounds.some(value => value.includes('.'));
  const boundSeconds = boundFractions || step % 60 !== 0 || bounds.some(value => value.split(':').length === 3);
  const [, , savedSeconds = ''] = timePart(input.value).split(':');
  const fractions = hasTime && (boundFractions || savedSeconds.includes('.'));
  const seconds = hasTime && (fractions || boundSeconds || !!savedSeconds);
  const language = input.closest('[lang]')?.lang || undefined;
  const localized = options => {
    try { return new Intl.DateTimeFormat(language, { calendar: 'gregory', ...options, timeZone: 'UTC' }); }
    catch { return new Intl.DateTimeFormat(undefined, { calendar: 'gregory', ...options, timeZone: 'UTC' }); }
  };
  const requested = input.getAttribute('data-bn-hour-cycle');
  const hourCycle = requested === 'h12' || requested === 'h23' ? requested :
    localized({ hour: 'numeric' }).resolvedOptions().hour12 ? 'h12' : 'h23';
  const formatValue = value => {
    if (!value) return '';
    const [date, time] = value.split('T');
    const [hours, minutes, seconds = 0, fraction = ''] = (time ?? date).split(/[:.]/);
    const showFraction = hasTime && (boundFractions || Number(fraction) > 0);
    const showSeconds = hasTime && (showFraction || boundSeconds || Number(seconds) > 0);
    // UTC coordinates format the components without interpreting local time as an instant.
    const stamp = new Date(0);
    if (hasDate) {
      const [y, m, d] = date.split('-').map(Number);
      stamp.setUTCFullYear(y, m - 1, d);
    }
    if (hasTime) stamp.setUTCHours(Number(hours), Number(minutes), Number(seconds), Number(fraction.padEnd(3, '0')));
    if (!Number.isFinite(+stamp)) return value;
    return localized({
      ...(hasDate ? { year: 'numeric', month: 'long', day: 'numeric' } : {}),
      ...(hasTime ? { hourCycle, hour: hourCycle === 'h12' ? 'numeric' : '2-digit', minute: '2-digit' } : {}),
      ...(showSeconds ? { second: '2-digit' } : {}),
      ...(showFraction ? { fractionalSecondDigits: 3 } : {}),
    }).format(stamp);
  };
  const period = pm => localized({ hour: 'numeric', hourCycle }).formatToParts(new Date((pm ? 13 : 1) * 3600000))
    .find(part => part.type === 'dayPeriod')?.value || (pm ? 'PM' : 'AM');
  return { formatValue, localized, timePart, step, seconds, fractions, twelveHour: hourCycle === 'h12', period };
}

function renderTemporalPicker({ input, panel, commit, cancel, icon }) {
  // Older engines may expose a requested date or time control as plain text.
  // The host leaves those fields unenhanced so their wire values stay intact.
  if (!['date', 'time', 'datetime-local'].includes(input.type)) return null;
  const doc = panel.ownerDocument;
  const hasDate = input.type !== 'time';
  const hasTime = input.type !== 'date';
  const pad = (n, places = 2) => String(n).padStart(places, '0');
  const make = (tag, attrs = {}, ...children) => {
    const el = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    el.append(...children);
    return el;
  };
  const button = (label, action, glyph) => {
    const el = make('button', { type: 'button' }, glyph ? icon(glyph) : label);
    if (glyph) el.setAttribute('aria-label', label);
    el.addEventListener('click', action);
    return el;
  };
  const formatting = temporalFormatting(input);
  const body = make('div', { 'data-bn': 'temporal-picker' });
  const preview = make('output', { role: 'status', 'aria-label': 'Selected value preview', 'data-temporal-preview': '' });
  const error = make('div', { role: 'alert' });
  const tell = message => { error.textContent = message; };
  const probe = input.cloneNode(false);
  // Use the browser's calendar validity and step base (min or defaultValue),
  // without writing to the real field while a selection is provisional.
  probe.removeAttribute('disabled');
  probe.removeAttribute('readonly');
  const parts = input.value.split('T');
  let chosen = hasDate ? parts[0] : '';
  let focusTarget;
  const clocks = [];
  let dayPeriod = 0;
  let periodButtons = [];
  panel.append(body);

  if (hasDate) {
    // The month grid follows BaseNative Calendar's Sunday-first convention.
    // UTC is only a coordinate system for calendar arithmetic. Never parse a
    // wall-clock datetime as an instant or serialize it through a time zone.
    const day = (year, month, date) => {
      const point = new Date(0);
      point.setUTCFullYear(year, month, date);
      return point;
    };
    const dateKey = d => [pad(d.getUTCFullYear(), 4), pad(d.getUTCMonth() + 1), pad(d.getUTCDate())].join('-');
    const parse = value => {
      const [y, m, d] = value.split('T')[0].split('-').map(Number);
      return day(y, m - 1, d);
    };
    const now = new Date();
    const today = day(now.getFullYear(), now.getMonth(), now.getDate());
    const bound = value => {
      probe.value = value;
      return probe.value ? parse(probe.value) : null;
    };
    const min = bound(input.min);
    const max = bound(input.max);
    let cursor = chosen ? parse(chosen) : today;
    if (!chosen && min && cursor < min) cursor = min;
    if (!chosen && max && cursor > max) cursor = max;
    const monthName = formatting.localized({ month: 'long', year: 'numeric' });
    const fullDate = formatting.localized({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const weekdayName = formatting.localized({ weekday: 'long' });
    const weekdayShort = formatting.localized({ weekday: 'short' });
    const title = make('strong', { 'aria-live': 'polite', 'aria-atomic': 'true' });
    const previous = button('Previous month', () => move(page(-1)), 'left');
    const next = button('Next month', () => move(page(1)), 'right');
    const weekdays = Array.from({ length: 7 }, (_, i) => day(2024, 0, 7 + i));
    const rows = make('tbody');
    const table = make('table', { role: 'grid' },
      make('thead', {}, make('tr', {}, ...weekdays.map(date =>
        make('th', { scope: 'col', 'aria-label': weekdayName.format(date) }, weekdayShort.format(date))))), rows);
    body.append(make('div', { 'data-calendar-nav': '' }, previous, title, next), table);

    function page(delta) {
      const year = cursor.getUTCFullYear(), month = cursor.getUTCMonth() + delta;
      const end = day(year, month + 1, 0).getUTCDate();
      return day(year, month, Math.min(cursor.getUTCDate(), end));
    }
    function move(target, focus = false) {
      if (!(target.getUTCFullYear() > 0)) return;
      cursor = target;
      renderMonth();
      if (focus) focusTarget.focus();
    }
    function renderMonth() {
      const year = cursor.getUTCFullYear(), month = cursor.getUTCMonth();
      const heading = monthName.format(cursor);
      if (title.textContent !== heading) title.textContent = heading;
      table.setAttribute('aria-label', heading);
      previous.disabled = !(page(-1).getUTCFullYear() > 0);
      next.disabled = !(page(1).getUTCFullYear() > 0);
      const offset = day(year, month, 1).getUTCDay();
      rows.replaceChildren();
      let row;
      for (let i = 0; i < 42; i++) {
        if (i % 7 === 0) {
          row = make('tr');
          rows.append(row);
        }
        const date = day(year, month, i + 1 - offset);
        if (!(date.getUTCFullYear() > 0)) {
          row.append(make('td'));
          continue;
        }
        const key = dateKey(date);
        const active = date.getTime() === cursor.getTime();
        const cell = make('td', { 'aria-selected': String(key === chosen) });
        const select = button(String(date.getUTCDate()), () => {
          if (unavailable) {
            tell('Choose an available date.');
            return;
          }
          chosen = key;
          tell('');
          previewDraft();
          move(date, true);
        });
        select.setAttribute('aria-label', fullDate.format(date));
        select.dataset.day = key;
        select.tabIndex = active ? 0 : -1;
        if (active) focusTarget = select;
        if (date.getUTCMonth() !== month) select.dataset.adjacent = '';
        if (date.getTime() === today.getTime()) select.setAttribute('aria-current', 'date');
        if (!hasTime) probe.value = key;
        const unavailable = (min && date < min) || (max && date > max) ||
          (!hasTime && !probe.validity.valid);
        if (unavailable) select.setAttribute('aria-disabled', 'true');
        cell.append(select);
        row.append(cell);
      }
    }
    rows.addEventListener('keydown', event => {
      const key = event.target.dataset.day;
      if (!key || event.altKey || event.metaKey || event.ctrlKey) return;
      const from = parse(key);
      const rtl = getComputedStyle(table).direction === 'rtl';
      const steps = {
        ArrowDown: 7, ArrowUp: -7, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1,
        Home: -from.getUTCDay(), End: 6 - from.getUTCDay(),
      };
      if (Object.hasOwn(steps, event.key)) {
        from.setUTCDate(from.getUTCDate() + steps[event.key]);
        event.preventDefault();
        move(from, true);
      } else if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        cursor = from;
        move(page((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)), true);
      }
    });
    renderMonth();
  }

  if (hasTime) {
    const { timePart, step, seconds: showSeconds, fractions, twelveHour, period } = formatting;
    const time = timePart(input.value || input.min);
    const [hours = 0, minutes = 0, seconds = 0, millis = ''] = time.split(/[:.]/).map((value, i) => i === 3 ? value : Number(value));
    const group = make('fieldset', {}, make('legend', {}, 'Time'));
    const controls = make('div', { 'data-clock': '' });
    const layout = make('div', { 'data-time-fields': '' }, controls);
    group.append(layout);
    body.append(group);

    const unit = (amount, range) => Number.isInteger(amount) && amount > 0 && range % amount === 0 && amount < range ? amount : 1;
    segment('Hours', twelveHour ? hours % 12 || 12 : hours, twelveHour ? 1 : 0, twelveHour ? 12 : 23, twelveHour ? 1 : 2, unit(step / 3600, 24) * 3600000);
    segment('Minutes', minutes, 0, 59, 2, unit(step / 60, 60) * 60000);
    if (showSeconds) segment('Seconds', seconds, 0, 59, 2, unit(step, 60) * 1000);
    if (fractions) segment('Millis', Number(millis.padEnd(3, '0')), 0, 999, 3, unit(step * 1000, 1000));
    if (twelveHour) {
      const options = make('div', { role: 'radiogroup', 'aria-label': 'Day period', 'data-day-period': '' });
      if (!showSeconds) layout.setAttribute('data-compact-period', '');
      periodButtons = [0, 1].map(index => {
        const choice = button(period(index), () => selectPeriod(index));
        choice.setAttribute('role', 'radio');
        choice.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          selectPeriod(1 - index);
          periodButtons[1 - index].focus();
        });
        options.append(choice);
        return choice;
      });
      layout.append(options);
      selectPeriod(Number(hours >= 12));
    }

    function segment(name, value, min, max, digits, increment) {
      const field = make('input', {
        type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: String(max).length,
        role: 'spinbutton', 'aria-valuemin': min, 'aria-valuemax': max,
      });
      field.value = pad(value, digits);
      const valid = () => /^\d+$/.test(field.value) && Number(field.value) >= min && Number(field.value) <= max;
      const update = () => {
        if (valid()) field.setAttribute('aria-valuenow', Number(field.value));
        else field.removeAttribute('aria-valuenow');
        field.removeAttribute('aria-invalid');
      };
      const edit = () => {
        update();
        tell('');
        previewDraft();
      };
      const change = direction => {
        if (clocks.every(clock => clock.valid())) {
          setClock(clockValue() + direction * increment);
        } else {
          field.value = pad(min, digits);
          edit();
        }
      };
      field.addEventListener('input', edit);
      field.addEventListener('focus', () => field.select());
      field.addEventListener('blur', () => {
        if (valid()) field.value = pad(Number(field.value), digits);
      });
      field.addEventListener('keydown', event => {
        if (event.key === 'ArrowUp') change(1);
        else if (event.key === 'ArrowDown') change(-1);
        else if (event.key === 'Home' || event.key === 'End') {
          field.value = pad(event.key === 'Home' ? min : max, digits);
          edit();
        } else if (event.key === 'Enter') apply();
        else return;
        event.preventDefault();
      });
      update();
      controls.append(make('div', {},
        button('Increase ' + name.toLowerCase(), () => change(1), 'up'),
        make('label', {}, field, name),
        button('Decrease ' + name.toLowerCase(), () => change(-1), 'down')));
      clocks.push({ field, valid, name, min, max, digits, update });
      focusTarget ??= field;
    }
  }

  function selectPeriod(index) {
    dayPeriod = index;
    periodButtons.forEach((choice, i) => {
      choice.setAttribute('aria-checked', String(i === index));
      choice.tabIndex = i === index ? 0 : -1;
    });
    tell('');
    previewDraft();
  }

  function clockValue() {
    const [h, m, s = 0, f = 0] = clocks.map(({ field }) => Number(field.value));
    const hour = formatting.twelveHour ? h % 12 + dayPeriod * 12 : h;
    return ((hour * 60 + m) * 60 + s) * 1000 + f;
  }

  function clockParts(value) {
    return [Math.floor(value / 3600000), Math.floor(value / 60000) % 60,
      Math.floor(value / 1000) % 60, value % 1000];
  }

  function setClock(value) {
    const day = 86400000;
    const parts = clockParts((value % day + day) % day);
    const hour = parts[0];
    if (formatting.twelveHour) parts[0] = hour % 12 || 12;
    clocks.forEach(({ field, digits, update }, i) => {
      field.value = pad(parts[i], digits);
      update();
    });
    selectPeriod(Number(hour >= 12));
  }

  function draftValue() {
    if (hasDate && !chosen || clocks.some(clock => !clock.valid())) return '';
    if (!hasTime) return chosen;
    const [hours, minutes, seconds, millis] = clockParts(clockValue());
    const time = pad(hours) + ':' + pad(minutes) + (formatting.seconds ? ':' + pad(seconds) : '') +
      (formatting.fractions ? '.' + pad(millis, 3) : '');
    return hasDate ? chosen + 'T' + time : time;
  }

  function previewDraft() {
    const value = draftValue();
    const text = formatting.formatValue(value);
    if (preview.textContent !== text) preview.textContent = text;
  }

  function apply() {
    if (hasDate && !chosen) {
      tell('Select a date first.');
      focusTarget.focus();
      return;
    }
    const invalid = clocks.find(clock => !clock.valid());
    if (invalid) {
      invalid.field.setAttribute('aria-invalid', 'true');
      tell('Enter ' + invalid.name.toLowerCase() + ' from ' + invalid.min + ' to ' + invalid.max + '.');
      invalid.field.focus();
      return;
    }
    probe.value = draftValue();
    if (!probe.value || !probe.validity.valid) {
      tell(probe.validationMessage || 'Choose a value that meets the required range and interval.');
      return;
    }
    commit(probe.value);
  }
  const actions = make('div', { 'data-picker-actions': '' });
  if (!input.required) actions.append(button('Clear', () => commit('')));
  actions.append(button('Cancel', cancel), button('Apply', apply));
  body.append(preview, error, actions);
  previewDraft();
  return focusTarget;
}`;

export const TEMPORAL_PICKER_CSS = `
[data-bn="picker-panel"] [data-bn="temporal-picker"] {
  --tp-label:var(--color-text-label,currentColor);
  --tp-muted:var(--color-text-label-2,var(--tp-label));
  --tp-line:var(--color-border-separator,currentColor);
  --tp-tint:var(--color-tint-strong,var(--color-tint,#1558a5));
  --tp-fill:var(--color-tint-fill,transparent);
  display:grid;grid-template-columns:minmax(0,1fr);gap:.5rem;transition-property:none;
  inline-size:min(19.25rem,100%);margin-inline:auto;min-inline-size:0;color:var(--tp-label);
  font-size:1rem;line-height:1.3;font-variant-numeric:tabular-nums;
}
[data-bn="picker-panel"][role="dialog"][data-compact-calendar] {padding-inline:0}
[data-compact-calendar] [data-bn="temporal-picker"] > :not(table) {margin-inline:.375rem}
[data-bn="temporal-picker"] :is(button,input) {
  box-sizing:border-box;display:grid;place-items:center;align-content:center;
  border:1px solid transparent;border-radius:var(--size-radius-sm,.6rem);
  min-inline-size:0;min-block-size:2.75rem;inline-size:100%;padding:0;
  background:transparent;color:inherit;font:inherit;cursor:pointer;
}
[data-bn="temporal-picker"] button svg {
  inline-size:var(--size-icon-sm,1rem);block-size:var(--size-icon-sm,1rem);pointer-events:none;
}
[data-bn="temporal-picker"] :is(button,input):is(:focus-visible,[data-keyboard-open]:focus) {
  outline:2px solid var(--color-focus-ring,var(--tp-tint));outline-offset:-3px;
}
[data-bn="temporal-picker"] [data-calendar-nav] {
  display:grid;grid-template-columns:2.75rem 1fr 2.75rem;align-items:center;text-align:center;
}
[data-bn="temporal-picker"] [data-calendar-nav] button,
[data-bn="temporal-picker"] [data-clock] button {color:var(--tp-tint)}
[data-bn="temporal-picker"] [data-calendar-nav]:dir(rtl) svg {transform:scaleX(-1)}
[data-bn="temporal-picker"] table {
  display:table;inline-size:100%;min-inline-size:0;table-layout:fixed;border-collapse:collapse;
  border-spacing:0;margin:0;border:0;background:transparent;
}
[data-bn="temporal-picker"] :is(td,th) {
  padding:0;text-align:center;border:0;background:transparent;white-space:normal;
}
[data-bn="temporal-picker"] th {
  font-size:.8125rem;font-weight:500;color:var(--tp-muted);padding-block:.25rem;
}
[data-bn="temporal-picker"] [data-day] {min-block-size:max(44px,2.75rem);border-radius:50%}
[data-bn="temporal-picker"] [data-adjacent] {color:var(--tp-muted)}
[data-bn="temporal-picker"] [aria-current="date"] {border-color:var(--tp-tint);font-weight:700}
[data-bn="temporal-picker"] button:is(:disabled,[aria-disabled="true"]) {
  color:var(--tp-muted);cursor:default;text-decoration:line-through;
}
@media(hover:hover) {
  [data-bn="temporal-picker"] :where(button:not(:disabled,[aria-disabled="true"]):hover) {background-color:var(--tp-fill)}
}
[data-bn="temporal-picker"] [aria-selected="true"] button,
[data-bn="temporal-picker"] [data-picker-actions] button:last-child {
  background-color:var(--tp-tint);color:var(--color-text-on-tint,#fff);
}
[data-bn="temporal-picker"] [aria-selected="true"] button:is(:focus-visible,[data-keyboard-open]:focus),
[data-bn="temporal-picker"] [data-picker-actions] button:last-child:focus-visible {outline-color:currentColor;outline-offset:-4px}
[data-bn="temporal-picker"] fieldset {margin:0;padding:0;border:0;min-inline-size:0}
[data-bn="temporal-picker"] legend {font-size:.875rem;padding:0;font-weight:600}
[data-bn="temporal-picker"] [data-clock] {
  display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;gap:.5rem;
}
[data-bn="temporal-picker"] [data-time-fields] {display:grid;gap:.375rem;align-items:center}
[data-bn="temporal-picker"] [data-compact-period] {grid-template-columns:minmax(0,1fr) auto}
[data-bn="temporal-picker"] [data-day-period] {
  display:flex;justify-self:end;gap:.125rem;padding:.125rem;
  border:1px solid var(--color-border-separator-opaque,var(--tp-muted));
  border-radius:var(--size-radius-sm,.6rem);
}
[data-bn="temporal-picker"] [data-day-period] button {
  min-inline-size:2.75rem;padding-inline:.25rem;font-size:.875rem;font-weight:600;
}
[data-bn="temporal-picker"] [data-day-period] [aria-checked="true"] {
  background:var(--tp-tint);color:var(--color-text-on-tint,#fff);
}
[data-bn="temporal-picker"] [data-day-period] [aria-checked="true"]:focus-visible {outline-color:currentColor}
[data-bn="temporal-picker"] [data-clock] label {
  display:grid;gap:.25rem;text-align:center;color:var(--tp-muted);
  font-size:.8125rem;overflow-wrap:anywhere;
}
[data-bn="temporal-picker"] [data-clock] input {
  cursor:text;background:var(--color-background-grouped,var(--tp-fill));
  border:1px solid var(--color-border-separator-opaque,var(--tp-muted));color:var(--tp-label);
  text-align:center;font-size:1.25rem;font-weight:600;
}
[data-bn="temporal-picker"] [role="alert"] {font-size:.875rem;color:var(--color-danger-strong,var(--tp-label))}
[data-bn="temporal-picker"] [data-temporal-preview] {font-size:.875rem;font-weight:600;color:var(--tp-label)}
[data-bn="temporal-picker"] :is([role="alert"],[role="status"]):empty {display:none}
[data-bn="temporal-picker"] [data-picker-actions] {
  display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.375rem;
  border-block-start:1px solid var(--tp-line);padding-block-start:.5rem;
}
[data-bn="temporal-picker"] [data-picker-actions] button {
  inline-size:auto;padding-inline:.75rem;font-weight:600;color:var(--tp-tint);
}
[data-bn="temporal-picker"] [data-picker-actions] button:nth-last-child(3) {margin-inline-end:auto;color:var(--tp-muted)}
/* A six-week month and the clock fit beside each other on short screens.
   Preserve the day targets and the scrollable single column at higher zoom. */
@media(min-width:35.5rem) and (max-height:36rem) {
  [data-bn="picker-panel"][role="dialog"][data-date-time]:not([data-compact-calendar]) {
    inline-size:36rem;padding:.375rem;
  }
  [data-bn="picker-panel"][data-date-time]:not([data-compact-calendar]) [data-bn="temporal-picker"] {
    inline-size:100%;grid-template-columns:19.25rem minmax(0,1fr);
    gap:0 .875rem;align-items:center;
  }
  [data-date-time]:not([data-compact-calendar]) [data-bn="temporal-picker"] table[role="grid"] {grid-column:1;grid-row:1/6}
  [data-date-time] [data-bn="temporal-picker"] [data-picker-actions] button {
    padding-inline:.5rem;
  }
}
@media(forced-colors:active) {
  [data-bn="temporal-picker"] :is([aria-selected="true"] button,[data-day-period] [aria-checked="true"]) {border:3px solid Highlight}
  [data-bn="temporal-picker"] :is(button,input):is(:focus-visible,[data-keyboard-open]:focus) {outline:2px dashed ButtonText}
}
`;
