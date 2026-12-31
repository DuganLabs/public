/**
 * Calendar and Pipeline scheduling components (ported from `@basenative/components` 2.3.2).
 *
 * Preserves GreenPut's exact `[data-bn="calendar*"]` and `[data-bn="pipeline*"]`
 * markup, multi-day event clipping, ARIA live-region announcements, native
 * HTML5 drag-and-drop, and select-then-place keyboard/pointer interaction while
 * emitting canonical unprefixed `--calendar-*` CSS custom properties.
 */
import { nextId } from '@basenative/components/ids';
import { escapeAttr, escapeText } from '@basenative/runtime/shared/escape';
import { attrsSuffix, renderBadge } from './bn-components.js';

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  status?: string;
  color?: string;
  assignee?: string;
  /** Render history without pickup, drag or a move instruction. Defaults to true. */
  movable?: boolean;
}

export interface RenderCalendarOptions {
  startDate: string;
  events?: CalendarEvent[];
  hours?: { start?: number; end?: number };
  timeZone?: string;
  toLocalDate?: (value: string) => string;
  now?: Date | string | number | null | false;
  emptyMessage?: string;
  id?: string;
  attrs?: string;
}

export interface CalendarDropEvent {
  eventId: string;
  date: string;
  hour: number;
  minute: number;
  datetime: string;
  sourceType: 'event' | 'pipeline' | string;
}

export interface PipelineBlockOptions {
  id: string;
  title: string;
  subtitle?: string;
  status?: string;
  attrs?: string;
}

export interface PipelineColumn {
  id: string;
  title: string;
  count?: number;
}

export interface PipelineCard {
  id: string;
  columnId: string;
  title: string;
  subtitle?: string;
  description?: string;
  status?: string;
  badge?: string;
  badgeVariant?: string;
  actions?: string;
  footer?: string;
}

export interface RenderPipelineOptions {
  columns?: PipelineColumn[];
  cards?: PipelineCard[];
  id?: string;
  emptyMessage?: string;
  attrs?: string;
}

export interface PipelineCardMoveEvent {
  cardId: string;
  targetColumnId: string;
  position: number;
}

const DEFAULT_HOURS = { start: 7, end: 19 };
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, '0');

function bindDrag(
  el: HTMLElement,
  handlers: Record<string, ((e: Event) => void) | undefined>,
): { destroy: () => void } {
  const entries = Object.entries(handlers).filter(
    (entry): entry is [string, (e: Event) => void] =>
      typeof entry[1] === 'function',
  );
  for (const [type, fn] of entries) el.addEventListener(type, fn);
  return {
    destroy() {
      for (const [type, fn] of entries) el.removeEventListener(type, fn);
    },
  };
}

function clearDragState(container: HTMLElement): void {
  container
    .querySelectorAll('[data-dragging], [data-picked], [data-drop-target]')
    .forEach((el) => {
      el.removeAttribute('data-dragging');
      el.removeAttribute('data-picked');
      el.removeAttribute('data-drop-target');
    });
}

function clearDropTargets(container: HTMLElement): void {
  if (typeof container.querySelectorAll !== 'function') return;
  container.querySelectorAll('[data-drop-target]').forEach((el) => {
    el.removeAttribute('data-drop-target');
  });
}

function readDragData(
  e: DragEvent,
): { type?: string; id?: string; cardId?: string } | null {
  try {
    return JSON.parse(e.dataTransfer?.getData('text/plain') || '');
  } catch {
    return null;
  }
}

function parseLocalDate(value: string | number | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const m = DATE_ONLY.exec(String(value));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(value);
}

function toLocalDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      throw new Error(
        `renderCalendar: unknown timeZone "${timeZone}" — pass an IANA zone name such as "Europe/London", or omit it to use the runtime's local zone`,
      );
    }
    zoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function localParts(
  value: string | number | Date,
  timeZone?: string,
): { date: string; hour: number } {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return { date: '', hour: 0 };
  if (!timeZone) {
    return {
      date: toLocalDateString(d),
      hour: d.getHours() + d.getMinutes() / 60,
    };
  }
  const parts = zoneFormatter(timeZone).formatToParts(d);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    date: `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`,
    hour: (get('hour') % 24) + get('minute') / 60,
  };
}

function formatDay(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${days[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}`;
}

function weekDates(startDate: string): string[] {
  const dates: string[] = [];
  const d = parseLocalDate(startDate);
  for (let i = 0; i < 7; i++) {
    dates.push(toLocalDateString(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

function timeLabel(value: string, timeZone?: string): string {
  return new Date(value).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  });
}

const clampHour = (h: number) => Math.min(24, Math.max(0, h));

const CALENDAR_HELP =
  'Press Enter or Space to pick up, arrow keys to move by time and day, Enter to drop, Escape to cancel; or tap the event, then a time slot.';
const PIPELINE_HELP =
  'Press Enter or Space to pick up, Up and Down to reorder, Left and Right to change column, Enter to drop, Escape to cancel; or tap the card, then a column.';

interface DaySegment {
  ev: CalendarEvent;
  from: number;
  to: number;
  continues: 'after' | 'both' | 'before' | null;
}

function daySegments(
  events: CalendarEvent[],
  dates: string[],
  partsOf: (value: string | number | Date) => { date: string; hour: number },
): Map<string, DaySegment[]> {
  const byDate = new Map<string, DaySegment[]>(dates.map((d) => [d, []]));
  for (const ev of events) {
    if (!ev || !ev.start) continue;
    const s = partsOf(ev.start);
    if (!s.date) continue;
    const e = ev.end ? partsOf(ev.end) : { date: '', hour: s.hour };
    const multiDay = Boolean(e.date && e.date > s.date);
    const lastDate = multiDay ? e.date : s.date;
    const sameDayEnd = e.date === s.date ? e.hour : s.hour;
    for (const date of dates) {
      if (date < s.date || date > lastDate) continue;
      const from = date === s.date ? s.hour : 0;
      const to = date === lastDate ? (multiDay ? e.hour : sameDayEnd) : 24;
      if (multiDay && date !== s.date && to <= 0) continue;
      const continues = !multiDay
        ? null
        : date === s.date
          ? 'after'
          : date === lastDate
            ? 'before'
            : 'both';
      byDate.get(date)?.push({ ev, from, to, continues });
    }
  }
  return byDate;
}

export function renderCalendar(options: RenderCalendarOptions): string {
  const {
    startDate,
    events = [],
    hours = {},
    timeZone,
    toLocalDate,
    now = new Date(),
    emptyMessage = 'No events',
    id = nextId('calendar'),
    attrs = '',
  } = options;

  const partsOf = (value: string | number | Date) => {
    const parts = localParts(value, timeZone);
    if (typeof toLocalDate !== 'function') return parts;
    const date = toLocalDate(String(value));
    return {
      date: typeof date === 'string' ? date : parts.date,
      hour: parts.hour,
    };
  };

  const dates = weekDates(startDate);
  const segmentsByDate = daySegments(events, dates, partsOf);
  const helpId = escapeAttr(`${id}-help`);

  let hourStart = hours.start;
  let hourEnd = hours.end;
  if (hourStart == null || hourEnd == null) {
    let lo = hourStart ?? DEFAULT_HOURS.start;
    let hi = hourEnd ?? DEFAULT_HOURS.end;
    for (const segments of segmentsByDate.values()) {
      for (const { from, to } of segments) {
        lo = Math.min(lo, Math.floor(from));
        hi = Math.max(hi, Math.ceil(to > from ? to : from + 0.5));
      }
    }
    hourStart = clampHour(hourStart ?? lo);
    hourEnd = clampHour(hourEnd ?? hi);
  }
  if (hourEnd <= hourStart) {
    hourEnd = Math.min(hourStart + 1, 24);
    hourStart = hourEnd - 1;
  }
  const totalHours = hourEnd - hourStart;

  let today = '';
  if (now != null && now !== false) {
    today =
      typeof now === 'string' && DATE_ONLY.test(now) ? now : partsOf(now).date;
  }
  const todayAttr = (date: string) => (date === today ? ' data-today' : '');

  const headerCells = dates
    .map(
      (d) =>
        `<div data-bn="calendar-day-header" data-date="${d}"${todayAttr(d)}${d === today ? ' aria-current="date"' : ''}><span>${formatDay(d)}</span></div>`,
    )
    .join('');

  const timeLabels: string[] = [];
  for (let h = hourStart; h < hourEnd; h++) {
    const label = h <= 12 ? `${h}am` : `${h - 12}pm`;
    timeLabels.push(
      `<div data-bn="calendar-time-label" data-hour="${h}" data-row="${h - hourStart + 1}">${h === 12 ? '12pm' : label}</div>`,
    );
  }

  const dayColumns = dates
    .map((date, colIndex) => {
      const eventBlocks = (segmentsByDate.get(date) ?? [])
        .sort((a, b) => a.from - b.from)
        .map(({ ev, from, to, continues }) => {
          const clampedFrom = Math.min(Math.max(from, hourStart), hourEnd);
          const clampedTo = Math.min(to > from ? to : from + 0.5, hourEnd);
          const startOffset = clampedFrom - hourStart;
          const endOffset = clampedTo - hourStart;
          const firstRow = Math.floor(startOffset);
          const lastRow = Math.max(Math.ceil(endOffset), firstRow + 1);
          const rows = lastRow - firstRow;
          const topRow = firstRow + 1;
          const lead = startOffset - firstRow;
          const trail = lastRow - endOffset;
          const statusAttr = ev.status
            ? ` data-status="${escapeAttr(ev.status)}"`
            : '';
          const continuesAttr = continues
            ? ` data-continues="${continues}"`
            : '';
          const colorAttr = ev.color
            ? ` data-event-color="${escapeAttr(ev.color)}"`
            : '';
          const offsetAttr =
            lead > 0 || trail > 0
              ? ` data-event-rows="${rows}" data-event-lead="${lead}" data-event-trail="${trail}"`
              : '';
          let startHour = Math.floor(clampedFrom);
          let startMinute = Math.round((clampedFrom - startHour) * 60);
          if (startMinute === 60) {
            startHour += 1;
            startMinute = 0;
          }

          const moveAttrs =
            ev.movable === false
              ? 'draggable="false"'
              : `draggable="true" tabindex="0" role="button" aria-describedby="${helpId}"`;
          return `<div data-bn="calendar-event" ${moveAttrs} data-date="${date}" data-hour="${startHour}" data-minute="${startMinute}" data-row="${topRow}" data-span="${rows}" data-event-id="${escapeAttr(ev.id)}"${continuesAttr}${statusAttr}${colorAttr}${offsetAttr} title="${escapeAttr(ev.title)}">
  <span data-bn="calendar-event-title">${escapeText(ev.title)}</span>
  ${ev.assignee ? `<span data-bn="calendar-event-assignee">${escapeText(ev.assignee)}</span>` : ''}
  <span data-bn="calendar-event-time">${timeLabel(ev.start, timeZone)} – ${timeLabel(ev.end, timeZone)}</span>
</div>`;
        })
        .join('');

      const hourSlots: string[] = [];
      for (let h = hourStart; h < hourEnd; h++) {
        hourSlots.push(
          `<div data-bn="calendar-slot" data-date="${date}" data-hour="${h}" data-row="${h - hourStart + 1}"></div>`,
        );
      }

      return `<div data-bn="calendar-day-column" data-date="${date}"${todayAttr(date)} data-col="${colIndex + 2}">
  ${hourSlots.join('')}
  ${eventBlocks}
</div>`;
    })
    .join('');

  return `<div data-bn="calendar" id="${escapeAttr(id)}"${attrsSuffix(attrs)}>
  <div data-bn="calendar-grid" data-hours="${totalHours}" data-cols="7">
    <div data-bn="calendar-corner"></div>
    ${headerCells}
    <div data-bn="calendar-time-gutter">
      ${timeLabels.join('')}
    </div>
    ${dayColumns}
  </div>
  ${events.some((ev) => ev.movable !== false) ? `<p data-bn="calendar-help" id="${helpId}">${CALENDAR_HELP}</p>` : ''}
  <div data-bn="calendar-status" aria-live="polite" aria-atomic="true"></div>
  ${events.length === 0 ? `<div data-bn="calendar-empty">${escapeText(emptyMessage)}</div>` : ''}
</div>`;
}

export function renderPipelineBlock(options: PipelineBlockOptions): string {
  const { id, title, subtitle, status, attrs = '' } = options;
  const statusAttr = status ? ` data-status="${escapeAttr(status)}"` : '';

  return `<div data-bn="pipeline-block" draggable="true" tabindex="0" data-block-id="${escapeAttr(id)}"${statusAttr}${attrsSuffix(attrs)}>
  <span data-bn="pipeline-block-title">${escapeText(title)}</span>
  ${subtitle ? `<span data-bn="pipeline-block-subtitle">${escapeText(subtitle)}</span>` : ''}
</div>`;
}

function renderPipelineCard(card: PipelineCard, helpId: string): string {
  const statusAttr = card.status
    ? ` data-status="${escapeAttr(card.status)}"`
    : '';
  const badge = card.badge
    ? renderBadge(escapeText(card.badge), {
        variant: card.badgeVariant || 'default',
      })
    : '';
  return `<article data-bn="pipeline-card" data-card-id="${escapeAttr(card.id)}" draggable="true" tabindex="0" aria-describedby="${helpId}"${statusAttr} title="${escapeAttr(card.title)}">
  <div data-bn="pipeline-card-title">${escapeText(card.title)}</div>${badge}
  ${card.subtitle ? `<div data-bn="pipeline-card-subtitle">${escapeText(card.subtitle)}</div>` : ''}
  ${card.description ? `<div data-bn="pipeline-card-description">${escapeText(card.description)}</div>` : ''}
  ${card.actions ? `<div data-bn="pipeline-card-actions">${card.actions}</div>` : ''}
  ${card.footer ? `<footer data-bn="pipeline-card-footer">${card.footer}</footer>` : ''}
</article>`;
}

export function renderPipeline(options: RenderPipelineOptions = {}): string {
  const {
    columns = [],
    cards = [],
    id = nextId('pipeline'),
    emptyMessage = 'No items',
    attrs = '',
  } = options;

  const helpId = escapeAttr(`${id}-help`);
  const columnElems = columns
    .map((col) => {
      const colCards = cards.filter((c) => c.columnId === col.id);
      const headingId = escapeAttr(`${id}-column-${col.id}`);
      const count = col.count ?? colCards.length;
      const cardsHtml = colCards
        .map((card) => renderPipelineCard(card, helpId))
        .join('');

      return `<section data-bn="pipeline-column" data-column-id="${escapeAttr(col.id)}" aria-labelledby="${headingId}">
  <header data-bn="pipeline-column-header" id="${headingId}"><span data-bn="pipeline-column-title">${escapeText(col.title)}</span><span data-bn="pipeline-column-count">${escapeText(String(count))}</span></header>
  <div data-bn="pipeline-column-cards">
    ${cardsHtml || `<div data-bn="pipeline-empty">${escapeText(emptyMessage)}</div>`}
  </div>
</section>`;
    })
    .join('');

  return `<div data-bn="pipeline" id="${escapeAttr(id)}"${attrsSuffix(attrs)}>
  ${columnElems}
  <p data-bn="pipeline-help" id="${helpId}">${PIPELINE_HELP}</p>
  <div data-bn="pipeline-status" aria-live="polite" aria-atomic="true"></div>
</div>`;
}

function slotMinute(e: MouseEvent, slot: HTMLElement, snap: number): number {
  const rect =
    typeof slot.getBoundingClientRect === 'function'
      ? slot.getBoundingClientRect()
      : null;
  if (!rect || !(rect.height > 0) || typeof e.clientY !== 'number') return 0;
  const fraction = Math.min(
    Math.max((e.clientY - rect.top) / rect.height, 0),
    0.999,
  );
  const step = snap > 1 ? snap : 1;
  return Math.min(Math.floor((fraction * 60) / step) * step, 59);
}

function shiftDate(date: string, days: number): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
}

function clockText(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

const isActivate = (e: KeyboardEvent) =>
  e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar';

const KEY_MOVES: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

function announce(container: HTMLElement, bn: string, text: string): void {
  const region =
    typeof container.querySelector === 'function'
      ? container.querySelector(`[data-bn="${bn}"]`)
      : null;
  if (region) region.textContent = text;
}

function itemLabel(el: HTMLElement, fallback: string): string {
  const title =
    typeof el.getAttribute === 'function' ? el.getAttribute('title') : null;
  return title || fallback;
}

// Keep a single time scale across the week. The quarter-hour drag step
// bounds the zoom, never the underlying interval or the label's time.
function layoutCalendarWeek(grid: HTMLElement): void {
  let hourRem = 3.5;
  const columns = Array.from(
    grid.querySelectorAll<HTMLElement>('[data-bn="calendar-day-column"]'),
    (day) => {
      const ends: number[] = [];
      let compact = false;
      const lanes = Array.from(
        day.querySelectorAll<HTMLElement>('[data-bn="calendar-event"]'),
        (el) => {
          const { row, span, eventLead, eventTrail } = el.dataset;
          const base = Number(row) - 1;
          const start = Math.round((base + Number(eventLead ?? 0)) * 60);
          const end = Math.round(
            (base + Number(span) - Number(eventTrail ?? 0)) * 60,
          );
          const minutes = end - start;
          if (minutes < 90) {
            compact = true;
            // 44px target and two 2px edge insets at default text size.
            hourRem = Math.max(hourRem, (3 * 60) / Math.max(15, minutes));
            el.setAttribute('data-compact', '');
          }
          // The renderer orders visits by start. Touching intervals share
          // a lane, overlapping ones keep separate focus and hit areas.
          let lane = ends.findIndex((freeAt) => freeAt <= start);
          if (lane === -1) lane = ends.length;
          ends[lane] = end;
          return { el, lane };
        },
      );
      const count = ends.length;
      if (count > 1) {
        for (const { el, lane } of lanes) {
          el.style.setProperty('--calendar-start', `${(lane * 100) / count}%`);
          el.style.setProperty(
            '--calendar-end',
            `${((count - lane - 1) * 100) / count}%`,
          );
        }
      }
      return compact || count > 1 ? 12 * count : 6;
    },
  );
  if (columns.some((width) => width > 6)) {
    grid.setAttribute('data-density', hourRem >= 6 ? 'quarters' : 'hourly');
    grid.style.setProperty('--calendar-hour', `${hourRem}rem`);
    grid.style.setProperty(
      '--calendar-days',
      columns.map((width) => `minmax(${width}rem, 1fr)`).join(' '),
    );
  }
}

// Run after each calendar render. Drag listeners stay on the host, but
// an asynchronous refresh replaces the event nodes and their geometry.
export function hydrateCalendarEvents(container: HTMLElement): void {
  // Hydrate dynamic per-event visual offsets/colors via CSSOM setProperty (no inline style attributes in SSR markup).
  if (typeof container.querySelectorAll === 'function') {
    container
      .querySelectorAll<HTMLElement>('[data-bn="calendar-grid"]')
      .forEach(layoutCalendarWeek);
    container
      .querySelectorAll<HTMLElement>('[data-bn="calendar-event"]')
      .forEach((evEl) => {
        const color = evEl.dataset?.eventColor;
        const rows = evEl.dataset?.eventRows;
        const lead = evEl.dataset?.eventLead;
        const trail = evEl.dataset?.eventTrail;
        if (color) evEl.style.setProperty('--calendar-event-color', color);
        if (rows) evEl.style.setProperty('--calendar-event-rows', rows);
        if (lead) evEl.style.setProperty('--calendar-event-lead', lead);
        if (trail) evEl.style.setProperty('--calendar-event-trail', trail);
      });
  }
}

export function initCalendarDragDrop(
  container: HTMLElement,
  callbacks: {
    onDrop?: (
      event: CalendarDropEvent,
    ) => void | boolean | Promise<void | boolean>;
    dragSource?: HTMLElement;
    snapMinutes?: number;
  } = {},
): { destroy: () => void } {
  const { onDrop, dragSource, snapMinutes = 15 } = callbacks;
  const step = snapMinutes > 1 ? snapMinutes : 1;
  const say = (text: string) => announce(container, 'calendar-status', text);
  const query = (selector: string) =>
    typeof container.querySelector === 'function'
      ? container.querySelector<HTMLElement>(selector)
      : null;
  const slotAt = (date: string, hour: number) =>
    query(
      `[data-bn="calendar-slot"][data-date="${date}"][data-hour="${hour}"]`,
    );

  hydrateCalendarEvents(container);

  let picked: { type: string; id: string; el: HTMLElement } | null = null;
  let target: { date: string; hour: number; minute: number } | null = null;

  function itemOf(node: EventTarget | null) {
    const el = node as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return null;
    const event = el.closest<HTMLElement>('[data-event-id]');
    if (event) {
      if (event.getAttribute?.('draggable') === 'false') return null;
      return {
        type: 'event',
        id: event.dataset.eventId ?? '',
        el: event,
      };
    }
    const block = el.closest<HTMLElement>('[data-block-id]');
    if (block) {
      return {
        type: 'pipeline',
        id: block.dataset.blockId ?? '',
        el: block,
      };
    }
    return null;
  }

  const label = () => (picked ? itemLabel(picked.el, picked.id) : '');

  function release() {
    if (picked) picked.el.removeAttribute('data-picked');
    picked = null;
    target = null;
    clearDropTargets(container);
  }

  function cancel() {
    if (!picked) return;
    const moved = label();
    release();
    say(`Cancelled moving ${moved}.`);
  }

  function initialTarget(el: HTMLElement) {
    const { date, hour, minute } = el.dataset ?? {};
    if (date && hour != null) {
      return {
        date,
        hour: parseInt(hour, 10),
        minute: parseInt(minute ?? '0', 10) || 0,
      };
    }
    const first = query('[data-bn="calendar-slot"]');
    return first
      ? {
          date: first.dataset.date ?? '',
          hour: parseInt(first.dataset.hour ?? '0', 10),
          minute: 0,
        }
      : null;
  }

  function showTarget() {
    clearDropTargets(container);
    const slot = target && slotAt(target.date, target.hour);
    if (slot) slot.setAttribute('data-drop-target', '');
  }

  function pick(item: { type: string; id: string; el: HTMLElement }) {
    release();
    picked = item;
    item.el.setAttribute('data-picked', '');
    if (item.type === 'event') {
      item.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    target = initialTarget(item.el);
    showTarget();
    say(
      target
        ? `Picked up ${label()}. Use the arrow keys to choose a new time, Enter to drop, Escape to cancel.`
        : `Picked up ${label()}. Choose a time slot to drop it on, or press Escape to cancel.`,
    );
  }

  function place(date: string, hour: number, minute: number) {
    if (!picked) return;
    const moved = label();
    const sourceType = picked.type;
    const eventId = picked.id;
    release();
    const result = onDrop?.({
      eventId,
      date,
      hour,
      minute,
      datetime: `${date}T${pad(hour)}:${pad(minute)}`,
      sourceType,
    });
    const confirm = (accepted: boolean | void) => {
      if (accepted !== false)
        say(
          `Moved ${moved} to ${formatDay(date)} at ${clockText(hour, minute)}.`,
        );
    };
    if (result instanceof Promise)
      void result.then(confirm, () => say('Could not move the event.'));
    else confirm(result);
  }

  function shiftTarget(
    from: { date: string; hour: number; minute: number },
    days: number,
    minutes: number,
  ) {
    let minute = from.minute + minutes;
    const carry = Math.floor(minute / 60);
    minute -= carry * 60;
    return {
      date: days ? shiftDate(from.date, days) : from.date,
      hour: from.hour + carry,
      minute,
    };
  }

  function dragstart(ev: Event) {
    const e = ev as DragEvent;
    release();
    const targetEl = e.target as HTMLElement | null;
    if (!targetEl || typeof targetEl.closest !== 'function') return;
    const event = targetEl.closest<HTMLElement>('[data-event-id]');
    const block = targetEl.closest<HTMLElement>('[data-block-id]');
    if (event?.getAttribute?.('draggable') === 'false') {
      e.preventDefault();
      return;
    }
    if (event && e.dataTransfer) {
      e.dataTransfer.setData(
        'text/plain',
        JSON.stringify({ type: 'event', id: event.dataset.eventId }),
      );
      e.dataTransfer.effectAllowed = 'move';
      event.setAttribute('data-dragging', '');
    } else if (block && e.dataTransfer) {
      e.dataTransfer.setData(
        'text/plain',
        JSON.stringify({ type: 'pipeline', id: block.dataset.blockId }),
      );
      e.dataTransfer.effectAllowed = 'copy';
      block.setAttribute('data-dragging', '');
    }
  }

  function click(ev: Event) {
    const e = ev as MouseEvent;
    const item = itemOf(e.target);
    if (item) {
      if (picked && picked.el === item.el) cancel();
      else pick(item);
      return;
    }
    if (!picked) return;
    const slot = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
      '[data-bn="calendar-slot"]',
    );
    if (slot) {
      place(
        slot.dataset.date ?? '',
        parseInt(slot.dataset.hour ?? '0', 10),
        slotMinute(e, slot, snapMinutes),
      );
    }
  }

  function keydown(ev: Event) {
    const e = ev as KeyboardEvent;
    if (e.key === 'Escape') {
      if (picked) {
        e.preventDefault();
        cancel();
      }
      return;
    }
    if (isActivate(e)) {
      const item = itemOf(e.target);
      if (picked && (!item || item.el === picked.el)) {
        e.preventDefault();
        if (target) place(target.date, target.hour, target.minute);
        return;
      }
      if (item) {
        e.preventDefault();
        pick(item);
      }
      return;
    }
    const move = KEY_MOVES[e.key];
    if (!move || !picked || !target) return;
    e.preventDefault();
    const next = shiftTarget(target, move[0], move[1] * step);
    if (!slotAt(next.date, next.hour)) return;
    target = next;
    showTarget();
    say(
      `${formatDay(next.date)} at ${clockText(next.hour, next.minute)}. Press Enter to drop ${label()} here.`,
    );
  }

  const handle = bindDrag(container, {
    dragstart,
    dragover(ev: Event) {
      const e = ev as DragEvent;
      const slot = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-bn="calendar-slot"]',
      );
      if (slot) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        slot.setAttribute('data-drop-target', '');
      }
    },
    dragleave(ev: Event) {
      const slot = (ev.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-bn="calendar-slot"]',
      );
      if (slot) slot.removeAttribute('data-drop-target');
    },
    drop(ev: Event) {
      const e = ev as DragEvent;
      e.preventDefault();
      const slot = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-bn="calendar-slot"]',
      );
      if (!slot) return;
      slot.removeAttribute('data-drop-target');

      const data = readDragData(e);
      if (data && data.id && onDrop) {
        const hour = parseInt(slot.dataset.hour ?? '0', 10);
        const minute = slotMinute(e, slot, snapMinutes);
        onDrop({
          eventId: data.id,
          date: slot.dataset.date ?? '',
          hour,
          minute,
          datetime: `${slot.dataset.date ?? ''}T${pad(hour)}:${pad(minute)}`,
          sourceType: data.type ?? 'event',
        });
      }
    },
    dragend() {
      release();
      clearDragState(container);
    },
    click,
    keydown,
  });

  const outside = (fn: (e: Event) => void) => (e: Event) => {
    if (
      typeof container.contains === 'function' &&
      container.contains(e.target as Node | null)
    ) {
      return;
    }
    fn(e);
  };
  const source =
    dragSource && dragSource !== container
      ? bindDrag(dragSource, {
          dragstart: outside(dragstart),
          dragend() {
            release();
            clearDragState(dragSource);
            clearDragState(container);
          },
          click: outside(click),
          keydown: outside(keydown),
        })
      : null;

  return {
    destroy() {
      handle.destroy();
      if (source) source.destroy();
    },
  };
}

function dropPosition(
  e: MouseEvent,
  cardArea: HTMLElement,
  draggedId: string,
): number {
  const all =
    typeof cardArea.querySelectorAll === 'function'
      ? Array.from(cardArea.querySelectorAll<HTMLElement>('[data-card-id]'))
      : [];
  const others = all.filter((c) => c.dataset?.cardId !== draggedId);
  const over = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
    '[data-card-id]',
  );
  if (!over) return others.length;
  if (over.dataset?.cardId === draggedId) return Math.max(all.indexOf(over), 0);
  const index = others.indexOf(over);
  if (index < 0) return others.length;
  const rect =
    typeof over.getBoundingClientRect === 'function'
      ? over.getBoundingClientRect()
      : null;
  const below = Boolean(
    rect &&
    rect.height > 0 &&
    typeof e.clientY === 'number' &&
    e.clientY > rect.top + rect.height / 2,
  );
  return below ? index + 1 : index;
}

export function initPipelineDragDrop(
  container: HTMLElement,
  callbacks: { onCardMove?: (event: PipelineCardMoveEvent) => void } = {},
): { destroy: () => void } {
  const { onCardMove } = callbacks;
  const say = (text: string) => announce(container, 'pipeline-status', text);
  const queryAll = (root: HTMLElement, selector: string): HTMLElement[] =>
    typeof root.querySelectorAll === 'function'
      ? Array.from(root.querySelectorAll<HTMLElement>(selector))
      : [];
  const queryOne = (root: HTMLElement, selector: string) =>
    typeof root.querySelector === 'function'
      ? root.querySelector<HTMLElement>(selector)
      : null;
  const columns = () => queryAll(container, '[data-column-id]');
  const columnOf = (columnId: string) =>
    columns().find((c) => c.dataset?.columnId === columnId) ?? null;
  const columnTitle = (column: HTMLElement) =>
    queryOne(column, '[data-bn="pipeline-column-title"]')?.textContent ||
    column.dataset.columnId ||
    '';

  let picked: { id: string; el: HTMLElement } | null = null;
  let target: { columnId: string; position: number } | null = null;

  const label = () => (picked ? itemLabel(picked.el, picked.id) : '');
  const othersIn = (column: HTMLElement) =>
    queryAll(column, '[data-card-id]').filter(
      (c) => c.dataset?.cardId !== picked?.id,
    );

  function release() {
    if (picked) picked.el.removeAttribute('data-picked');
    picked = null;
    target = null;
    clearDropTargets(container);
  }

  function cancel() {
    if (!picked) return;
    const moved = label();
    release();
    say(`Cancelled moving ${moved}.`);
  }

  function showTarget() {
    clearDropTargets(container);
    const column = target && columnOf(target.columnId);
    const area =
      column && queryOne(column, '[data-bn="pipeline-column-cards"]');
    if (area) area.setAttribute('data-drop-target', '');
  }

  function pick(card: HTMLElement) {
    release();
    picked = { id: card.dataset.cardId ?? '', el: card };
    card.setAttribute('data-picked', '');
    const column = card.closest<HTMLElement>('[data-column-id]');
    if (column) {
      target = {
        columnId: column.dataset.columnId ?? '',
        position: Math.max(queryAll(column, '[data-card-id]').indexOf(card), 0),
      };
    } else {
      const first = columns()[0];
      target = first
        ? { columnId: first.dataset.columnId ?? '', position: 0 }
        : null;
    }
    showTarget();
    say(
      `Picked up ${label()}. Use the arrow keys to choose a column and position, Enter to drop, Escape to cancel.`,
    );
  }

  function place(columnId: string, position: number) {
    if (!picked) return;
    const moved = label();
    const cardId = picked.id;
    const column = columnOf(columnId);
    release();
    if (onCardMove) onCardMove({ cardId, targetColumnId: columnId, position });
    say(
      `Moved ${moved} to ${column ? columnTitle(column) : columnId}, position ${position + 1}.`,
    );
  }

  function click(ev: Event) {
    const e = ev as MouseEvent;
    const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
      '[data-card-id]',
    );
    if (card && (!picked || picked.el === card)) {
      if (picked) cancel();
      else pick(card);
      return;
    }
    if (!picked) return;
    const cardArea = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
      '[data-bn="pipeline-column-cards"]',
    );
    const column = cardArea?.closest<HTMLElement>('[data-column-id]');
    if (cardArea && column) {
      place(
        column.dataset.columnId ?? '',
        dropPosition(e, cardArea, picked.id),
      );
    }
  }

  function keydown(ev: Event) {
    const e = ev as KeyboardEvent;
    if (e.key === 'Escape') {
      if (picked) {
        e.preventDefault();
        cancel();
      }
      return;
    }
    if (isActivate(e)) {
      const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-card-id]',
      );
      if (picked && (!card || card === picked.el)) {
        e.preventDefault();
        if (target) place(target.columnId, target.position);
        return;
      }
      if (card) {
        e.preventDefault();
        pick(card);
      }
      return;
    }
    const move = KEY_MOVES[e.key];
    if (!move || !picked || !target) return;
    e.preventDefault();
    const all = columns();
    const column =
      all[
        all.findIndex((c) => c.dataset?.columnId === target?.columnId) + move[0]
      ];
    if (!column) return;
    const max = othersIn(column).length;
    const position = Math.min(Math.max(target.position + move[1], 0), max);
    target = { columnId: column.dataset.columnId ?? '', position };
    showTarget();
    say(
      `${columnTitle(column)}, position ${position + 1} of ${max + 1}. Press Enter to drop ${label()} here.`,
    );
  }

  return bindDrag(container, {
    dragstart(ev: Event) {
      const e = ev as DragEvent;
      const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-card-id]',
      );
      if (!card || !e.dataTransfer) return;
      release();

      e.dataTransfer.setData(
        'text/plain',
        JSON.stringify({
          type: 'pipeline-card',
          cardId: card.dataset.cardId,
        }),
      );
      e.dataTransfer.effectAllowed = 'move';
      card.setAttribute('data-dragging', '');
    },
    dragover(ev: Event) {
      const e = ev as DragEvent;
      const cardArea = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-bn="pipeline-column-cards"]',
      );
      if (cardArea) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        cardArea.setAttribute('data-drop-target', '');
      }
    },
    dragleave(ev: Event) {
      if (!(ev.target as HTMLElement | null)?.closest?.('[data-card-id]')) {
        clearDropTargets(container);
      }
    },
    drop(ev: Event) {
      const e = ev as DragEvent;
      e.preventDefault();
      const cardArea = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '[data-bn="pipeline-column-cards"]',
      );
      if (!cardArea) return;
      cardArea.removeAttribute('data-drop-target');

      const data = readDragData(e);
      const targetColumn = cardArea.closest<HTMLElement>('[data-column-id]');
      if (data && data.cardId && onCardMove && targetColumn) {
        onCardMove({
          cardId: data.cardId,
          targetColumnId: targetColumn.dataset.columnId ?? '',
          position: dropPosition(e, cardArea, data.cardId),
        });
      }
    },
    dragend() {
      release();
      clearDragState(container);
    },
    click,
    keydown,
  });
}
