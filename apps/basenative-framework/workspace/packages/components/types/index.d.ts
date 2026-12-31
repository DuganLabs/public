import type { Signal } from '@basenative/runtime';

/*
 * Type declarations for @basenative/components.
 *
 * The public surface is the Holy Trinity catalog: every component is
 * an aggregate carrying its name, root element, create() view-model
 * factory, registerVariants, and the URLs of its template and styles.
 * Server-side assembly goes through the registry + loader; the legacy
 * string renderers (the render and init functions) were removed in 3.0.
 */

// ---------------------------------------------------------------- shared

/** A component aggregate: the module shape of every src/<name>/index.js. */
export interface ComponentDef {
  name: string;
  root: string;
  create: (props: never) => unknown;
  registerVariants: (registry: Registry) => void;
  template: URL | null;
  styles: URL | null;
}

// A name known at import time has a specific factory. An untyped registry
// entry retains ComponentDef's safe, uncallable parameter.
type TypedComponent<K extends keyof FactoryInputs.Factories> =
  Omit<ComponentDef, 'create'> & { create: FactoryInputs.Factories[K] };

export interface Registry {
  registerComponent: (def: {
    name: string;
    root: string;
    create: (props: never) => unknown;
    template?: string;
    styles?: string;
  }) => unknown;
  registerVariant: (component: string, name: string) => void;
  resolveVariant: (component: string, name: string) => string;
  listVariants: (component: string) => string[];
  listComponents: () => string[];
  getComponent: (name: string) => {
    name: string;
    root: string;
    create: (props: never) => unknown;
    template: string;
    styles: string;
  };
}

// Deterministic ids. Hydration needs either explicit `id` options or an
// identical render order on server and client with resetIds() per request.
export function nextId(prefix: string): string;
export function resetIds(): void;

// ---------------------------------------------------------------- registry & loader

export function createRegistry(): Registry;
/** The default registry instance, for apps that do not need isolation. */
export const registry: Registry;
export function validateTemplate(html: string): void;
export function validateCss(css: string): void;
export function loadRegistry(): Registry;
export function renderComponent(
  registry: Registry,
  renderFn: (template: string, context: object) => string,
  name: string,
  props: object,
): { html: string; viewModel: unknown };
/** The token sheet plus each used component's styles, synchronously. */
export function assembleStyles(registry: Registry, usedNames: string[]): string;

// ---------------------------------------------------------------- components

export const accordion: TypedComponent<'accordion'>;
export const alert: TypedComponent<'alert'>;
export const appBar: TypedComponent<'appBar'>;
export const appShell: TypedComponent<'appShell'>;
export const avatar: TypedComponent<'avatar'>;
export const badge: TypedComponent<'badge'>;
export const breadcrumb: TypedComponent<'breadcrumb'>;
export const button: TypedComponent<'button'>;
export const calendar: TypedComponent<'calendar'>;
export const card: TypedComponent<'card'>;
export const checkbox: TypedComponent<'checkbox'>;
export const choiceGroup: TypedComponent<'choiceGroup'>;
export const codeBlock: TypedComponent<'codeBlock'>;
export const combobox: TypedComponent<'combobox'>;
export const commandPalette: TypedComponent<'commandPalette'>;
export const datagrid: TypedComponent<'datagrid'>;
export const dialog: TypedComponent<'dialog'>;
export const divider: TypedComponent<'divider'>;
export const drawer: TypedComponent<'drawer'>;
export const dropdownMenu: TypedComponent<'dropdownMenu'>;
export const emptyState: TypedComponent<'emptyState'>;
export const field: TypedComponent<'field'>;
/** Bind the field's live validation report under a root (the document by default). Idempotent per root. */
export function bindFieldValidation(root?: Document | Element): void;
/** Report one control's validity on its field; returns whether it is valid. */
export function reportField(control: HTMLInputElement): boolean;
export const form: TypedComponent<'form'>;
export const hero: TypedComponent<'hero'>;
export const input: TypedComponent<'input'>;
export const listGroup: TypedComponent<'listGroup'>;
export const multiselect: TypedComponent<'multiselect'>;
export const pagination: TypedComponent<'pagination'>;
export const pipeline: TypedComponent<'pipeline'>;
export const popover: TypedComponent<'popover'>;
export const progress: TypedComponent<'progress'>;
export const radio: TypedComponent<'radio'>;
export const rating: TypedComponent<'rating'>;
export const searchField: TypedComponent<'searchField'>;
export const segmentedControl: TypedComponent<'segmentedControl'>;
export const select: TypedComponent<'select'>;
export const sidebar: TypedComponent<'sidebar'>;
export const siteFooter: TypedComponent<'siteFooter'>;
export const skeleton: TypedComponent<'skeleton'>;
export const spinner: TypedComponent<'spinner'>;
export const stepper: TypedComponent<'stepper'>;
export const table: TypedComponent<'table'>;
export const tabs: TypedComponent<'tabs'>;
export const tag: TypedComponent<'tag'>;
export const textarea: TypedComponent<'textarea'>;
export const themeToggle: TypedComponent<'themeToggle'>;
export const toast: TypedComponent<'toast'>;
export const toggle: TypedComponent<'toggle'>;
export const toolbar: TypedComponent<'toolbar'>;
export const tooltip: TypedComponent<'tooltip'>;
export const tree: TypedComponent<'tree'>;
export const virtualizer: TypedComponent<'virtualizer'>;

// ---------------------------------------------------------------- toast queue

export interface ToastItem {
  message: string;
  tone?: string;
  dismissHtml?: string;
  id?: string;
  duration?: number;
}

export function createToaster(options?: { duration?: number }): {
  items: Signal<ToastItem[]>;
  push: (item: ToastItem) => string;
  dismiss: (id: string) => void;
};

// ---------------------------------------------------------------- calendar state

export function createCalendarState(options?: object): unknown;
export function createPipelineState(options?: object): unknown;
export function eventsCollide(a: object, b: object): boolean;
export function updateEvent(state: unknown, id: string, updates: object): unknown;
export function getEventDuration(event: object): number;

// ---------------------------------------------------------------- retained utilities

export function renderSkeleton(options?: object): string;
export function renderLayoutGrid(options?: object): string;
export function layoutGridStyles(): string;

// BEGIN generated factory inputs (scripts/build-factory-types.mjs)
export declare namespace FactoryInputs {
  export type AccordionProps = {
      summary: string;
      bodyHtml?: string | undefined;
      name?: string | undefined;
      open?: boolean | undefined;
      variant?: string | undefined;
  };
  export type AlertProps = {
      title: string;
      body: string;
      dismissHtml?: string | undefined;
      variant?: string | undefined;
  };
  export type AppBarItem = {
      label: string;
      href: string;
      current?: boolean | undefined;
      iconHtml?: string | undefined;
  };
  export type AppBarProps = {
      items: AppBarItem[];
      barLimit?: number | undefined;
      moreLabel?: string | undefined;
      label?: string | undefined;
      id?: string | undefined;
      variant?: string | undefined;
  };
  export type AppShellProps = {
      sidebarHtml: string;
      appBarHtml: string;
      contentHtml: string;
      headerHtml?: string | undefined;
      mainId?: string | undefined;
      variant?: string | undefined;
  };
  export type AvatarProps = {
      src?: string | undefined;
      alt?: string | undefined;
      initials?: string | undefined;
      variant?: string | undefined;
  };
  export type BadgeProps = {
      label: string;
      variant?: string | undefined;
  };
  export type BreadcrumbItem = {
      label: string;
      href?: string | undefined;
  };
  export type BreadcrumbProps = {
      items: BreadcrumbItem[];
      label?: string | undefined;
      variant?: string | undefined;
  };
  export type ButtonProps = {
      label: string;
      variant?: string | undefined;
      size?: "sm" | "md" | "lg" | undefined;
      href?: string | undefined;
      type?: "button" | "reset" | "submit" | undefined;
      disabled?: boolean | undefined;
      busy?: boolean | undefined;
      loading?: boolean | undefined;
      onActivate?: ((event: MouseEvent) => void) | undefined;
  };
  export type CalendarEvent = {
      id?: string | undefined;
      date: string;
      title: string;
      at: string;
      timeLabel: string;
  };
  export type CalendarProps = {
      year: number;
      month: number;
      today?: string | undefined;
      selected?: string | undefined;
      events?: CalendarEvent[] | undefined;
      onDrop?: ((drop: {
          eventId: string;
          date: string;
          hour: number;
          minute: number;
          datetime: string;
          sourceType: string;
      }) => void) | undefined;
      prevHtml?: string | undefined;
      nextHtml?: string | undefined;
      bodyHtml?: string | undefined;
      prevLabel?: string | undefined;
      nextLabel?: string | undefined;
      onMonthChange?: ((event: {
          year: number;
          month: number;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type CardProps = {
      title: string;
      body: string;
      variant?: string | undefined;
      footerHtml?: string | undefined;
  };
  export type CheckboxProps = {
      label: string;
      checked?: boolean | undefined;
      disabled?: boolean | undefined;
      onToggle?: ((checked: boolean) => void) | undefined;
  };
  export type ChoiceOption = {
      value: string;
      contentHtml: string;
  };
  export type ChoiceChange = {
      name: string;
      mode: string;
      values: string[];
      changed: string;
      selected: boolean;
  };
  export type ChoiceGroupProps = {
      legend: string;
      name: string;
      type?: "checkbox" | "radio" | undefined;
      options: ChoiceOption[];
      value?: string | undefined;
      values?: string[] | undefined;
      variant?: string | undefined;
      onChange?: ((change: ChoiceChange) => void) | undefined;
  };
  export type CodeBlockProps = {
      code: string;
      caption?: string | undefined;
      actionsHtml?: string | undefined;
      variant?: string | undefined;
  };
  export type ComboboxOption = {
      value: string;
      label: string;
  };
  export type ComboboxProps = {
      id: string;
      label: string;
      inputHtml: string;
      options?: ComboboxOption[] | undefined;
      open?: boolean | undefined;
      activeValue?: string | undefined;
      onSelect?: ((event: {
          value: string;
          label: string;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type PaletteOption = {
      value: string;
      label: string;
  };
  export type PaletteGroup = {
      heading: string;
      options: PaletteOption[];
  };
  export type CommandPaletteProps = {
      id: string;
      label: string;
      searchHtml: string;
      groups?: PaletteGroup[] | undefined;
      activeValue?: string | undefined;
      emptyText?: string | undefined;
      onSelect?: ((event: {
          value: string;
          label: string;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type DatagridColumn = {
      key: string;
      label: string;
      sort?: string | undefined;
      sortHtml?: string | undefined;
      card?: "summary" | "status" | undefined;
  };
  export type DatagridRow = {
      cells: string[];
      id?: string | undefined;
      selectHtml?: string | undefined;
      label?: string | undefined;
  };
  export type DatagridProps = {
      columns: DatagridColumn[];
      rows: DatagridRow[];
      caption?: string | undefined;
      orientation?: "item" | "metric" | undefined;
      selectable?: boolean | undefined;
      selectedIds?: string[] | undefined;
      selectAllHtml?: string | undefined;
      onSort?: ((sort: {
          key: string;
          dir: "asc" | "desc";
      }) => void) | undefined;
      onSelectionChange?: ((ids: string[]) => void) | undefined;
      variant?: string | undefined;
  };
  export type DialogProps = {
      title: string;
      body?: string | undefined;
      bodyHtml?: string | undefined;
      childrenHtml?: string | undefined;
      id?: string | undefined;
      onChange?: ((open: boolean) => void) | undefined;
      variant?: string | undefined;
      closeHtml?: string | undefined;
      footerHtml?: string | undefined;
  };
  export type DividerProps = {
      variant?: "default" | "strong" | "subtle" | "vertical" | undefined;
  };
  export type DrawerProps = {
      title: string;
      body?: string | undefined;
      bodyHtml?: string | undefined;
      childrenHtml?: string | undefined;
      id?: string | undefined;
      onChange?: ((open: boolean) => void) | undefined;
      closeHtml?: string | undefined;
      footerHtml?: string | undefined;
      variant?: string | undefined;
  };
  export type DropdownMenuItem = {
      label?: string | undefined;
      href?: string | undefined;
      action?: string | undefined;
      disabled?: boolean | undefined;
      destructive?: boolean | undefined;
      tone?: string | undefined;
      separator?: boolean | undefined;
  };
  export type DropdownMenuProps = {
      items: DropdownMenuItem[];
      id?: string | undefined;
      popover?: boolean | "auto" | "manual" | undefined;
      label?: string | undefined;
      onSelect?: ((action: string, item: DropdownMenuItem) => void) | undefined;
      onClose?: (() => void) | undefined;
      variant?: string | undefined;
  };
  export type EmptyStateProps = {
      title: string;
      body?: string | undefined;
      mediaHtml?: string | undefined;
      actionHtml?: string | undefined;
      variant?: string | undefined;
  };
  export type FieldProps = {
      label: string;
      controlId: string;
      controlHtml?: string | undefined;
      variant?: string | undefined;
      hint?: string | undefined;
      error?: string | undefined;
      success?: string | undefined;
      required?: boolean | undefined;
      requiredMark?: string | undefined;
      requiredText?: string | undefined;
      optional?: boolean | undefined;
      optionalText?: string | undefined;
      prefix?: string | undefined;
      suffix?: string | undefined;
      leadingHtml?: string | undefined;
      trailingHtml?: string | undefined;
      reveal?: boolean | undefined;
      revealLabel?: string | undefined;
      clearable?: boolean | undefined;
      clearLabel?: string | undefined;
      stepper?: boolean | undefined;
      maxlength?: number | undefined;
      value?: string | undefined;
      length?: number | undefined;
      name?: string | undefined;
      filesText?: string | undefined;
  };
  export type FormProps = {
      name?: string | undefined;
      heading?: string | undefined;
      fieldsHtml: string;
      summaryHtml?: string | undefined;
      actionsHtml?: string | undefined;
      onSubmit?: ((event: {
          name: string;
      }) => void) | undefined;
      variant?: string | undefined;
      statusMessage?: string | undefined;
  };
  export type HeroFields = {
      title?: string | undefined;
      titleHtml?: string | undefined;
      headingLevel?: "h1" | "h2" | undefined;
      eyebrow?: string | undefined;
      lede?: string | undefined;
      ledeHtml?: string | undefined;
      mediaSrc?: string | undefined;
      mediaAlt?: string | undefined;
      mediaHtml?: string | undefined;
      actionsHtml?: string | undefined;
      afterHtml?: string | undefined;
      actionsLabel?: string | undefined;
      variant?: string | undefined;
  };
  export type HeroProps = HeroFields & ({
      title: string;
  } | {
      titleHtml: string;
  });
  export type InputProps = {
      value?: string | undefined;
      id?: string | undefined;
      variant?: string | undefined;
      type?: string | undefined;
      phoneCountry?: "US" | undefined;
      disabled?: boolean | undefined;
      invalid?: boolean | undefined;
      name?: string | undefined;
      placeholder?: string | undefined;
      autocomplete?: string | undefined;
      inputmode?: string | undefined;
      required?: boolean | undefined;
      readonly?: boolean | undefined;
      pattern?: string | undefined;
      min?: string | number | undefined;
      max?: string | number | undefined;
      step?: string | number | undefined;
      minlength?: number | undefined;
      maxlength?: number | undefined;
      accept?: string | undefined;
      multiple?: boolean | undefined;
      title?: string | undefined;
  };
  export type ListGroupItem = {
      label?: string | undefined;
      contentHtml?: string | undefined;
      trailingHtml?: string | undefined;
  };
  export type ListGroupProps = {
      items: ListGroupItem[];
      variant?: string | undefined;
  };
  export type MultiselectOption = {
      value: string;
      label: string;
      dismissHtml?: string | undefined;
  };
  export type MultiselectProps = {
      id: string;
      label: string;
      inputHtml: string;
      options?: MultiselectOption[] | undefined;
      selected?: {
          value: string;
          label: string;
          dismissHtml: string;
      }[] | undefined;
      open?: boolean | undefined;
      onChange?: ((event: {
          values: string[];
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type PaginationProps = {
      page: number;
      pages: number;
      hrefFor?: ((page: number) => string) | undefined;
      label?: string | undefined;
      prevLabel?: string | undefined;
      nextLabel?: string | undefined;
      variant?: string | undefined;
  };
  export type PipelineColumn = {
      title: string;
      cardsHtml: string[];
  };
  export type PipelineProps = {
      columns: PipelineColumn[];
      onCardMove?: ((move: {
          fromColumn: number;
          fromIndex: number;
          toColumn: number;
          toIndex: number;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type PopoverProps = {
      triggerHtml: string;
      contentHtml: string;
      id?: string | undefined;
      mode?: "auto" | "manual" | undefined;
      label?: string | undefined;
      variant?: string | undefined;
  };
  export type ProgressProps = {
      value?: number | null | undefined;
      max?: number | undefined;
      variant?: string | undefined;
  };
  export type RadioOption = {
      value: string;
      label: string;
  };
  export type RadioProps = {
      legend: string;
      name: string;
      options: RadioOption[];
      value?: string | undefined;
      variant?: string | undefined;
      onChoose?: ((value: string) => void) | undefined;
  };
  export type RatingProps = {
      legend: string;
      name: string;
      starHtml: string;
      value?: number | undefined;
      max?: number | undefined;
      onChange?: ((change: {
          name: string;
          mode: string;
          values: number[];
          changed: number;
          selected: boolean;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type SearchFieldProps = {
      label: string;
      controlId: string;
      name?: string | undefined;
      value?: string | undefined;
      clearLabel?: string | undefined;
      placeholder?: string | undefined;
      submitHtml?: string | undefined;
      onSearch?: ((event: {
          name: string;
          value: string;
      }) => void) | undefined;
      onClear?: ((event: {
          name: string;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type SegmentedOption = {
      value: string;
      label: string;
  };
  export type SegmentedControlProps = {
      legend: string;
      name: string;
      options: SegmentedOption[];
      value?: string | undefined;
      onChange?: ((change: {
          name: string;
          mode: string;
          values: string[];
          changed: string;
          selected: boolean;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type SelectOption = {
      value: string;
      label: string;
  };
  export type SelectProps = {
      options: SelectOption[];
      value?: string | undefined;
      id?: string | undefined;
      name?: string | undefined;
      label?: string | undefined;
      variant?: string | undefined;
      open?: boolean | undefined;
      disabled?: boolean | undefined;
      onChoose?: ((value: string) => void) | undefined;
  };
  export type SidebarItem = {
      label: string;
      href?: string | undefined;
      value?: string | undefined;
      pressed?: string | boolean | undefined;
      current?: boolean | undefined;
      iconHtml?: string | undefined;
  };
  export type SidebarSection = {
      label?: string | undefined;
      items: SidebarItem[];
  };
  export type SidebarProps = {
      sections: SidebarSection[];
      label?: string | undefined;
      variant?: string | undefined;
      headerHtml?: string | undefined;
  };
  export type SiteFooterLink = {
      label: string;
      href: string;
  };
  export type SiteFooterGroup = {
      label?: string | undefined;
      ariaLabel?: string | undefined;
      links: SiteFooterLink[];
  };
  export type SiteFooterProps = {
      groups: SiteFooterGroup[];
      noteHtml?: string | undefined;
      variant?: string | undefined;
  };
  export type SkeletonProps = {
      variant?: string | undefined;
      size?: string | undefined;
  };
  export type SpinnerProps = {
      label?: string | undefined;
      size?: string | undefined;
      variant?: string | undefined;
  };
  export type StepperStep = {
      value: string;
      label: string;
      detail?: string | undefined;
  };
  export type StepperProps = {
      name?: string | undefined;
      steps: StepperStep[];
      current?: string | undefined;
      onStep?: ((event: {
          name: string;
          index: number;
          value: string;
          label: string;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type TableCell = {
      text: string;
      contentHtml?: string | undefined;
      header?: boolean | undefined;
      card?: "summary" | "status" | undefined;
      small?: boolean | undefined;
      current?: string | undefined;
      numeric?: boolean | undefined;
      label?: string | undefined;
  };
  export type TableProps = {
      columns: string[];
      rows: (string | TableCell)[][];
      numeric?: number[] | undefined;
      caption?: string | undefined;
      orientation?: "item" | "metric" | undefined;
      rowLabels?: string[] | undefined;
      variant?: string | undefined;
  };
  export type TabItem = {
      value: string;
      label: string;
      panelHtml: string;
      disabled?: boolean | undefined;
  };
  export type TabsProps = {
      id: string;
      label: string;
      name?: string | undefined;
      tabs: TabItem[];
      value?: string | undefined;
      activation?: "manual" | "automatic" | undefined;
      onSelect?: ((change: {
          name: string;
          mode: string;
          values: string[];
          changed: string;
          selected: boolean;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type TagProps = {
      label: string;
      value?: string | undefined;
      variant?: "default" | "success" | "info" | "danger" | "warning" | undefined;
      removable?: boolean | undefined;
      removeLabel?: string | undefined;
      onRemove?: ((value: string) => void) | undefined;
  };
  export type TextareaProps = {
      value?: string | undefined;
      id?: string | undefined;
      rows?: number | undefined;
      placeholder?: string | undefined;
      variant?: string | undefined;
      disabled?: boolean | undefined;
      invalid?: boolean | undefined;
      name?: string | undefined;
      readonly?: boolean | undefined;
      required?: boolean | undefined;
      minlength?: number | undefined;
      maxlength?: number | undefined;
  };
  export type ThemeToggleProps = {
      legend?: string | undefined;
      name?: string | undefined;
      value?: string | undefined;
      onThemeChange?: ((event: {
          name: string;
          mode: string;
          previousMode: string;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type ToastItem = {
      message: string;
      tone?: string | undefined;
      dismissHtml?: string | undefined;
  };
  export type ToastProps = {
      items?: ToastItem[] | undefined;
      label?: string | undefined;
      live?: string | undefined;
      variant?: string | undefined;
      onPauseChange?: ((paused: boolean) => void) | undefined;
  };
  export type ToggleProps = {
      label: string;
      checked?: boolean | undefined;
      disabled?: boolean | undefined;
      onToggle?: ((checked: boolean) => void) | undefined;
  };
  export type ToolbarProps = {
      label: string;
      actionsHtml: string;
      overflowHtml?: string | undefined;
      overflowLabel?: string | undefined;
      overflowOpen?: boolean | undefined;
      onOverflow?: ((event: {
          open: boolean;
      }) => void) | undefined;
      variant?: string | undefined;
  };
  export type TooltipProps = {
      text: string;
      invokerHtml: string;
      id?: string | undefined;
      variant?: string | undefined;
  };
  export type TreeItem = {
      id?: string | undefined;
      label: string;
      expanded?: boolean | undefined;
      toggleHtml?: string | undefined;
      childrenHtml?: string | undefined;
  };
  export type TreeProps = {
      items: TreeItem[];
      selectedId?: string | undefined;
      onToggle?: ((id: string, expanded: boolean) => void) | undefined;
      onSelect?: ((id: string) => void) | undefined;
      variant?: string | undefined;
      nested?: boolean | undefined;
  };
  export type VirtualizerProps = {
      id: string;
      total: number;
      scrollTop?: number | undefined;
      rowHeight?: number | undefined;
      viewportRows?: number | undefined;
      overscan?: number | undefined;
      itemHtmlFor?: ((index: number) => string) | undefined;
      labelFor?: ((index: number) => string) | undefined;
      variant?: string | undefined;
  };
  export interface Factories {
    accordion: (props: AccordionProps) => unknown;
    alert: (props: AlertProps) => unknown;
    appBar: (props: AppBarProps) => unknown;
    appShell: (props: AppShellProps) => unknown;
    avatar: (props: AvatarProps) => unknown;
    badge: (props: BadgeProps) => unknown;
    breadcrumb: (props: BreadcrumbProps) => unknown;
    button: (props: ButtonProps) => unknown;
    calendar: (props: CalendarProps) => unknown;
    card: (props: CardProps) => unknown;
    checkbox: (props: CheckboxProps) => unknown;
    choiceGroup: (props: ChoiceGroupProps) => unknown;
    codeBlock: (props: CodeBlockProps) => unknown;
    combobox: (props: ComboboxProps) => unknown;
    commandPalette: (props: CommandPaletteProps) => unknown;
    datagrid: (props: DatagridProps) => unknown;
    dialog: (props: DialogProps) => unknown;
    divider: (props?: DividerProps) => unknown;
    drawer: (props: DrawerProps) => unknown;
    dropdownMenu: (props: DropdownMenuProps) => unknown;
    emptyState: (props: EmptyStateProps) => unknown;
    field: (props: FieldProps) => unknown;
    form: (props: FormProps) => unknown;
    hero: (props: HeroProps) => unknown;
    input: (props?: InputProps) => unknown;
    listGroup: (props: ListGroupProps) => unknown;
    multiselect: (props: MultiselectProps) => unknown;
    pagination: (props: PaginationProps) => unknown;
    pipeline: (props: PipelineProps) => unknown;
    popover: (props: PopoverProps) => unknown;
    progress: (props?: ProgressProps) => unknown;
    radio: (props: RadioProps) => unknown;
    rating: (props: RatingProps) => unknown;
    searchField: (props: SearchFieldProps) => unknown;
    segmentedControl: (props: SegmentedControlProps) => unknown;
    select: (props: SelectProps) => unknown;
    sidebar: (props: SidebarProps) => unknown;
    siteFooter: (props: SiteFooterProps) => unknown;
    skeleton: (props?: SkeletonProps) => unknown;
    spinner: (props?: SpinnerProps) => unknown;
    stepper: (props: StepperProps) => unknown;
    table: (props: TableProps) => unknown;
    tabs: (props: TabsProps) => unknown;
    tag: (props: TagProps) => unknown;
    textarea: (props?: TextareaProps) => unknown;
    themeToggle: (props?: ThemeToggleProps) => unknown;
    toast: (props: ToastProps) => unknown;
    toggle: (props: ToggleProps) => unknown;
    toolbar: (props: ToolbarProps) => unknown;
    tooltip: (props: TooltipProps) => unknown;
    tree: (props: TreeProps) => unknown;
    virtualizer: (props: VirtualizerProps) => unknown;
  }
}
// END generated factory inputs
