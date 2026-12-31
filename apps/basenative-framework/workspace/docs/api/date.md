# @basenative/date

The package renders native HTML date and time fields for server templates. It exports `renderDatepicker`, `renderTimepicker`, `renderDateRange` and `generateCalendarMonth`.

```sh
npm install @basenative/date
```

## Render an appointment form

```js
import { renderDatepicker, renderTimepicker } from '@basenative/date';

const date = renderDatepicker({
  id: 'service-date', name: 'service_date', label: 'Service date',
  value: '2027-01-14', min: '2027-01-01', max: '2027-01-31', step: 1, required: true,
});
const time = renderTimepicker({
  id: 'arrival-time', name: 'arrival_time', label: 'Arrival time',
  value: '09:00', step: 900, required: true,
});

const html = `<form method="get">
  ${date}
  ${time}
  <button type="submit">Show values</button>
</form>`;
```

A named, enabled date field submits a calendar date such as `2027-01-14`. A time field submits a clock time such as `09:00`, with seconds or fractional seconds when needed. Neither value includes a time zone. The browser may display both in a localized format. Disabled controls are omitted from submission.

For a combined value, use a labelled HTML `<input type="datetime-local" name="appointment">`. Its value is a wall time such as `2027-01-14T09:00` without an offset. Use the intended time zone only when converting it to an instant. Keep a date-only value as a calendar date.

## Labels, constraints and attributes

Give each field a visible label and a unique `id`. The renderers associate `label` with the input when provided. Supply your own associated label if the surrounding form already renders one. Native keyboard behavior follows the browser and platform. These renderers work before JavaScript loads. Provide a format hint for browsers that treat date and time inputs as plain text.

| Renderer | Options |
| --- | --- |
| `renderDatepicker(options)` | `id`, `name`, `label`, `value`, `min`, `max`, `step`, `required`, `disabled`, `attrs`. Step is in days. |
| `renderTimepicker(options)` | Same options as the date renderer. `step` is in seconds, for example `900` for 15 minutes. Both renderers accept `step: 'any'`. |
| `renderDateRange(options)` | `id`, `label` for the legend, `nameStart`, `nameEnd`, `valueStart`, `valueEnd`, and shared `min`, `max`, `required`, `disabled` and `attrs`. The default names are `start_date` and `end_date`. |

`attrs` is trusted raw attribute markup. Date and time renderers append it to their input. The range renderer appends it to the fieldset. For example, a fixed attribute string such as `attrs: 'aria-describedby="service-hint"'` can link a date field to its hint. Keep request input out of this slot. Validate date, time, bounds and step on the server, plus the order of the two dates for a range.

The [DuganLabs site kit picker](https://github.com/DuganLabs/public/blob/main/libs/basenative/src/picker.js) enhances these same native controls where the site kit is loaded. Its calendar arrows move between days, Page Up and Page Down change month, and Escape dismisses without applying. The actual named input retains form validation and submission. The standalone `@basenative/date` package only renders the fields.

## Calendar data

`generateCalendarMonth(year, month)` accepts a four-digit year and a zero-indexed month. It returns `year`, `month`, `monthName`, `daysInMonth` and the needed array of seven-cell weeks. Padding cells are `null`. Other cells have `day` and a `YYYY-MM-DD` string in `date`.

```js
import { generateCalendarMonth } from '@basenative/date';

const { weeks } = generateCalendarMonth(2027, 0);
const januaryDates = weeks.flat().filter(Boolean).map(day => day.date);
```
